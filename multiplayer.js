// Multiplayer without a server of our own. The browsers are connected directly (WebRTC);
// the public PeerJS service is only used to find each other by the code of the room.
//
// The player who opened the room is the host. The host's browser asks the questions and
// decides who was first, and sends the complete state of the game to everyone after
// every change. Used by running.html, when its address contains ?room=CODE.

const ROOM_CODE = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
const inRoom = ROOM_CODE !== "";

const PEER_PREFIX = "gemeindeguessr-";
const REVEAL_SECONDS = 4;
const PING_SECONDS = 3;
const LOST_SECONDS = 15;
const CONNECT_SECONDS = 30;
const MIN_SECONDS = 3;
const MAX_SECONDS = 600;
const MAX_NAME_LENGTH = 20;

var peer;
var isHost = false;
var myId;
var hostConnection;          // Guests only
var guestConnections = {};   // Host only, by player id
var roomState;               // What the host has sent last
var shownState;              // What is currently on the screen
var roomDeadline;
var roomMapReady = false;
var roomFailed = false;
var myGuess;
var questionsLeft = [];      // Host only
var roomTimer;

function element(id) {
    return document.getElementById(id);
}

// --- Connecting -------------------------------------------------------------------

function enterRoom() {
    element("lobby").hidden = false;
    element("roomCode").textContent = ROOM_CODE;
    element("playerName").value = localStorage.getItem("gemeindeguessr.name") || "";
    element("endButton").textContent = "Leave";
    element("foundCaption").textContent = "Question";

    let script = document.createElement("script");
    script.src = "peerjs-1.5.5.min.js";
    script.onload = function () {
        if (sessionStorage.getItem("gemeindeguessr.hostOf") === ROOM_CODE) {
            openRoom(5);
        } else {
            joinRoom();
        }
    };
    script.onerror = function () { showRoomError("The multiplayer mode could not be loaded.") };
    document.head.append(script);

    setTimeout(function () {
        if (!roomState) showRoomError("Connecting took too long. Please try again.");
    }, CONNECT_SECONDS * 1000);

    // Tell the others right away when leaving
    window.addEventListener("pagehide", function () { if (peer) peer.destroy() });
    window.addEventListener("pageshow", function (e) { if (e.persisted) location.reload() });
}

function createPeer(id) {
    let options = { secure: true };
    peer = id ? new Peer(id, options) : new Peer(options);
    // Only needed for new players to find the room; the game goes on without
    peer.on("disconnected", function () {
        let current = peer;
        setTimeout(function () {
            if (current === peer && !peer.destroyed && peer.disconnected) peer.reconnect();
        }, 2000);
    });
}

function openRoom(attempts) {
    createPeer(PEER_PREFIX + ROOM_CODE);
    peer.on("open", function () {
        if (isHost) return; // Reconnected
        isHost = true;
        myId = "host";
        element("endButton").textContent = "End Game";
        roomState = {
            phase: "lobby", round: 0, seconds: 20, players: [], found: [],
            area: localStorage.getItem("gemeindeguessr.area"),
            district: localStorage.getItem("gemeindeguessr.district") || "",
            districtName: localStorage.getItem("gemeindeguessr.districtName") || ""
        };
        addPlayer(myId, element("playerName").value);
        completeLoad();
        publish();
        setInterval(checkGuests, PING_SECONDS * 1000);
    });
    peer.on("connection", acceptGuest);
    peer.on("error", function (error) {
        if (error.type !== "unavailable-id") {
            if (!isHost) showRoomError("Could not open the room. Please check your internet connection.");
            return;
        }
        // Right after a reload, the code is still taken for a moment. Otherwise
        // this is a copy of the host's tab
        peer.destroy();
        if (attempts > 1) {
            setTimeout(openRoom, 1000, attempts - 1);
        } else {
            sessionStorage.removeItem("gemeindeguessr.hostOf");
            joinRoom();
        }
    });
}

function joinRoom() {
    let id = sessionStorage.getItem("gemeindeguessr.playerId") || crypto.getRandomValues(new Uint32Array(2)).join("-");
    sessionStorage.setItem("gemeindeguessr.playerId", id);

    createPeer();
    peer.on("open", function () {
        if (hostConnection) return; // Reconnected
        hostConnection = peer.connect(PEER_PREFIX + ROOM_CODE, { reliable: true, serialization: "json" });
        let lastSeen = Date.now();
        hostConnection.on("open", function () {
            hostConnection.send({ type: "hello", id: id, name: element("playerName").value });
        });
        hostConnection.on("data", function (message) {
            lastSeen = Date.now();
            if (message.type === "welcome") myId = message.id;
            if (message.type === "state") receiveState(message.state, message.remaining);
        });
        hostConnection.on("close", lostHost);
        setInterval(function () {
            if (hostConnection.open) hostConnection.send({ type: "ping" });
            if (Date.now() - lastSeen > LOST_SECONDS * 1000) lostHost();
        }, PING_SECONDS * 1000);
    });
    peer.on("error", function (error) {
        if (error.type === "peer-unavailable") {
            showRoomError("There is no room with this code. The host has to keep the game open.");
        } else if (!roomState) {
            showRoomError("Could not connect. Please check your internet connection.");
        }
    });
}

function lostHost() {
    showRoomError(roomState
        ? "The connection to the host was lost."
        : "Could not connect to the host. Some networks don't allow direct connections.");
}

function showRoomError(text) {
    if (roomFailed) return;
    roomFailed = true;
    clearTimeout(roomTimer);
    if (peer) peer.destroy();
    element("lobby").hidden = false;
    element("lobbyTitle").textContent = "Not connected";
    element("lobbyStatus").textContent = text;
    element("lobbyDetails").hidden = true;
    element("retryButton").hidden = false;
}

// --- Host -------------------------------------------------------------------------

function acceptGuest(connection) {
    let id;
    connection.on("data", function (message) {
        if (!message || typeof message !== "object") return;
        connection.lastSeen = Date.now();
        if (message.type === "hello" && !id) {
            id = String(message.id).slice(0, 40);
            // The same tab opened twice, or someone using the id of the host
            if (id === myId || guestConnections[id]) id = connection.connectionId;
            guestConnections[id] = connection;
            addPlayer(id, message.name);
            connection.send({ type: "welcome", id: id });
            publish();
        }
        if (message.type === "name" && id) renamePlayer(id, message.name);
        if (message.type === "ready" && id) setReady(id, message.ready);
        if (message.type === "guess" && id) judgeGuess(id, message.round, message.city);
    });
    connection.on("close", function () {
        if (id && guestConnections[id] === connection) removeGuest(id);
    });
}

function checkGuests() {
    Object.entries(guestConnections).forEach(function ([id, connection]) {
        if (Date.now() - connection.lastSeen > LOST_SECONDS * 1000) {
            connection.close();
            if (guestConnections[id]) removeGuest(id);
        } else if (connection.open) {
            connection.send({ type: "ping" });
        }
    });
}

function findPlayer(id) {
    return roomState.players.find(function (p) { return p.id === id });
}

function cleanName(name, fallback) {
    return String(name || "").trim().slice(0, MAX_NAME_LENGTH) || fallback;
}

// Players who come back keep their points, and are back in the game right away
function addPlayer(id, name) {
    let player = findPlayer(id);
    if (!player) {
        player = { id: id, points: 0, guessed: false, ready: false, fallback: "Player " + (roomState.players.length + 1) };
        roomState.players.push(player);
    }
    player.connected = true;
    player.name = cleanName(name, player.fallback);
}

function renamePlayer(id, name) {
    let player = findPlayer(id);
    player.name = cleanName(name, player.fallback);
    publish();
}

function removeGuest(id) {
    delete guestConnections[id];
    if (roomState.phase === "lobby") {
        roomState.players = roomState.players.filter(function (p) { return p.id !== id });
    } else {
        findPlayer(id).connected = false;
    }
    if (!startIfAllReady() && !endRoundIfAllGuessed()) publish();
}

// The game starts when everyone in the waiting room has clicked on "Play".
// Who joins a running game takes part from that click on
function setReady(id, ready) {
    findPlayer(id).ready = Boolean(ready);
    if (!startIfAllReady()) publish();
}

function startIfAllReady() {
    let everyoneReady = roomState.players.length >= 2
        && roomState.players.every(function (p) { return p.ready });
    if (roomState.phase !== "lobby" || !everyoneReady) return false;
    startRoomGame();
    return true;
}

function publish() {
    let remaining = roomDeadline ? Math.max(0, roomDeadline - Date.now()) : 0;
    let message = { type: "state", state: roomState, remaining: remaining };
    Object.values(guestConnections).forEach(function (c) { if (c.open) c.send(message) });
    renderRoom();
}

function startRoomGame() {
    roomState.found = [];
    roomState.asked = 0;
    roomState.total = polygonLayers.length;
    roomState.players.forEach(function (p) { p.points = 0 });

    // Every commune is asked once, in random order
    questionsLeft = polygonLayers.map(function (_, i) { return i });
    for (let i = questionsLeft.length - 1; i > 0; i--) {
        let j = Math.floor(Math.random() * (i + 1));
        [questionsLeft[i], questionsLeft[j]] = [questionsLeft[j], questionsLeft[i]];
    }
    nextQuestion();
}

function nextQuestion() {
    if (questionsLeft.length === 0) return endRoomGame();

    roomState.phase = "question";
    roomState.round++;
    roomState.asked++;
    roomState.city = questionsLeft.pop();
    roomState.winner = null;
    roomState.players.forEach(function (p) { p.guessed = false });
    roomDeadline = Date.now() + roomState.seconds * 1000;
    roomTimer = setTimeout(endRound, roomState.seconds * 1000, null);
    publish();
}

// Everyone has one guess per question. The first right one to arrive gets the point
function judgeGuess(id, round, city) {
    let player = findPlayer(id);
    if (roomState.phase !== "question" || round !== roomState.round || player.guessed || !player.ready) return;

    player.guessed = true;
    if (city === roomState.city) {
        player.points++;
        roomState.found.push(city);
        endRound(id);
    } else if (!endRoundIfAllGuessed()) {
        publish();
    }
}

function endRoundIfAllGuessed() {
    let allGuessed = roomState.players.every(function (p) { return p.guessed || !p.connected || !p.ready });
    if (roomState.phase !== "question" || !allGuessed) return false;
    endRound(null);
    return true;
}

function endRound(winner) {
    clearTimeout(roomTimer);
    roomDeadline = undefined;
    roomState.phase = "reveal";
    roomState.winner = winner;
    roomTimer = setTimeout(nextQuestion, REVEAL_SECONDS * 1000);
    publish();
}

function endRoomGame() {
    clearTimeout(roomTimer);
    roomDeadline = undefined;
    roomState.phase = "end";
    publish();
}

function backToLobby() {
    roomState.phase = "lobby";
    roomState.players = roomState.players.filter(function (p) { return p.connected });
    roomState.players.forEach(function (p) { p.ready = false });
    publish();
}

// --- Everyone -----------------------------------------------------------------------

function receiveState(state, remaining) {
    let isFirst = !roomState;
    roomState = state;
    roomDeadline = state.phase === "question" ? Date.now() + remaining : undefined;
    if (isFirst) {
        // Play on the area that the host has selected
        ["area", "district", "districtName"].forEach(function (key) {
            localStorage.setItem("gemeindeguessr." + key, state[key]);
        });
        completeLoad();
    }
    renderRoom();
}

// Called when the polygons are loaded
function setRoomMapReady() {
    roomMapReady = true;
    setInterval(showRemainingTime, 250);
    renderRoom();
}

function guessInRoom(layer) {
    if (roomState.phase !== "question" || myGuess || findPlayer(myId).guessed) return;
    myGuess = layer;

    let city = polygonLayers.findIndex(function (p) { return p.layer === layer });
    if (city !== roomState.city) {
        highlight(layer, GUESS_COLOR);
        element("questionCaption").textContent = "Wrong! Wait for the others";
    }
    if (isHost) {
        judgeGuess(myId, roomState.round, city);
    } else {
        hostConnection.send({ type: "guess", round: roomState.round, city: city });
    }
}

function showRemainingTime() {
    let seconds = roomDeadline ? Math.max(0, Math.ceil((roomDeadline - Date.now()) / 1000)) : 0;
    element("time").textContent = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

// In the waiting room, before the game or when joining a running one
function isWaiting() {
    return roomState.phase === "lobby" || (roomState.phase !== "end" && !findPlayer(myId).ready);
}

function renderRoom() {
    if (roomFailed) return;
    renderLobby();
    // The game itself needs the map
    if (!roomMapReady || isWaiting()) return;

    let isNew = !shownState || shownState.round !== roomState.round || shownState.phase !== roomState.phase;
    shownState = { round: roomState.round, phase: roomState.phase };
    renderScores(element("scores"));
    element("found").textContent = roomState.asked + " / " + roomState.total;
    showRemainingTime();
    if (!isNew) return;

    clearHighlights();
    markFoundInRoom();
    randomCity = polygonLayers[roomState.city];
    element("randomCity").textContent = randomCity.name;
    element("questionMark").hidden = roomState.phase !== "question";
    if (roomState.phase === "question") {
        myGuess = undefined;
        element("questionCaption").textContent =
            findPlayer(myId).guessed ? "Wrong! Wait for the others" : "Where is";
    } else if (roomState.phase === "reveal") {
        showRoundResult();
    }
}

function markFoundInRoom() {
    polygonLayers.forEach(function (p, i) {
        let isFound = roomState.found.includes(i);
        if (isFound !== Boolean(p.found)) p.layer.setStyle(isFound ? FOUND_STYLE : DEFAULT_STYLE);
        p.found = isFound;
    });
}

function showRoundResult() {
    let winner = roomState.winner && findPlayer(roomState.winner);
    element("questionCaption").textContent = !winner ? "Nobody found"
        : winner.id === myId ? "You found" : winner.name + " found";
    if (winner && winner.id === myId) return;

    if (myGuess && myGuess !== randomCity.layer) highlight(myGuess, GUESS_COLOR);
    highlight(randomCity.layer, ANSWER_COLOR);
    separateLabels();
    moveToAnswer(randomCity.layer, myGuess || randomCity.layer);
}

function renderScores(list) {
    let waiting = isWaiting();
    let players = roomState.players.filter(function (p) { return waiting ? p.connected : p.ready });
    if (!waiting) players.sort(function (a, b) { return b.points - a.points });

    list.replaceChildren(...players.map(function (player) {
        let item = document.createElement("li");
        let name = document.createElement("span");
        name.textContent = player.name + (player.id === myId ? " (you)" : "");
        let status = document.createElement("strong");
        status.textContent = !waiting ? player.points : player.ready ? "✓ Ready" : "Waiting…";
        item.append(name, status);
        // Can't guess at the moment
        item.classList.toggle("out", !waiting && (!player.connected || (player.guessed && roomState.phase === "question")));
        return item;
    }));
}

// The waiting room and the final ranking
function renderLobby() {
    let { phase, area, districtName, seconds, players } = roomState;
    let waiting = isWaiting();
    let ready = findPlayer(myId).ready;
    let region = districtName || (area === "ch" ? "Schweiz" : area.toUpperCase());

    element("lobby").hidden = !(waiting || phase === "end");
    element("lobbyTitle").textContent = waiting ? "Waiting room" : "Final ranking";
    element("lobbyStatus").hidden = !waiting;
    element("lobbyStatus").textContent = region + ", " + seconds + " seconds per question. "
        + (phase !== "lobby" ? "The game is already running."
            : players.length < 2 ? "Send the link or the code to your friends."
            : "The game starts when everyone has clicked on Play.");
    element("invitation").hidden = !waiting;
    renderScores(element("lobbyPlayers"));
    element("hostControls").hidden = !(isHost && waiting);
    element("playButton").hidden = !waiting;
    element("playButton").disabled = !roomMapReady;
    element("playButton").textContent = !roomMapReady ? "Loading map…"
        : ready ? "Waiting for the others… (cancel)" : "Play";
    element("againButton").hidden = !(isHost && phase === "end");
}

function toggleReady() {
    let ready = !findPlayer(myId).ready;
    if (isHost) setReady(myId, ready);
    else hostConnection.send({ type: "ready", ready: ready });
}

// Host only
function changeSeconds() {
    let seconds = Math.round(Number(element("secondsInput").value)) || 20;
    roomState.seconds = Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, seconds));
    element("secondsInput").value = roomState.seconds;
    publish();
}

function changeName() {
    let name = element("playerName").value;
    localStorage.setItem("gemeindeguessr.name", name.trim());
    if (isHost) renamePlayer(myId, name);
    else if (hostConnection && hostConnection.open) hostConnection.send({ type: "name", name: name });
}

function copyRoomLink() {
    let button = element("copyButton");
    navigator.clipboard.writeText(location.href).then(
        function () { button.textContent = "Copied!" },
        function () { prompt("Send this link to your friends:", location.href) }
    );
    setTimeout(function () { button.textContent = "Copy link" }, 2000);
}

function leaveRoom() {
    location.href = "/";
}
