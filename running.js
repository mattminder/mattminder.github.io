// Colors on the map, chosen to go with the satellite tiles (see style.css)
const BORDER_COLOR = "#FFFFFF"; // also used in style.css
const FOUND_COLOR = "#BFC2C5";
const GUESS_COLOR = "#DA2C38";
const ANSWER_COLOR = "#F8C537";

var map;
var polygonLayers;
var randomCity;
var randomIndex;
var backgroundMap;
var backgroundMapIsShowing;
var points;
var mapIsMoving = false;
var highlightedLayers = [];
var lastAnswer;

// Functions interacting with localStorage
function getPoints() {
    return Number(localStorage.getItem("gemeindeguessr.points"));
}

function setPoints(points) {
    localStorage.setItem("gemeindeguessr.points", points);
}

function increasePoints(delta) {
    points = getPoints();
    setPoints(points + delta);
}

function getNumberOfGuesses() {
    return Number(localStorage.getItem("gemeindeguessr.guesses"));
}

function increaseNumberOfGuesses() {
    currentGuesses = getNumberOfGuesses();
    localStorage.setItem("gemeindeguessr.guesses", currentGuesses + 1);
}


// Convert only the municipalities of the selected canton or district to GeoJSON
function selectMunicipalities(topology) {
    let area = localStorage.getItem("gemeindeguessr.area");
    let district = Number(localStorage.getItem("gemeindeguessr.district"));

    let geometries = topology.objects.municipalities.geometries.filter(
        function ({ properties }) {
            // Liechtenstein is stored like a canton, but isn't part of Switzerland
            return (area === "ch" ? properties.canton !== "li" : properties.canton === area)
                && (!district || properties.district === district);
        }
    );
    return topojson.feature(topology, { type: "GeometryCollection", geometries: geometries });
}

function setUp() {
    // Create map and attach id to element with id "mapid"
    map = L.map('mapid').setView([46.6, 8.5], 8);
    map.on("zoomend", separateLabels);
    map.on("zoomend", updateBorderWidth);
    updateBorderWidth();
    showPoints();
    showGuesses();

    // add openstreetmap-tiles in the background
    addBackgroundMap()
}

// Up to zoom level 8, all of Switzerland is in view and the borders are dense
function updateBorderWidth() {
    map.getContainer().classList.toggle("zoomed-out", map.getZoom() <= 8);
}

function addBackgroundMap() {
    var url = 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage-product/default/current/3857/{z}/{x}/{y}.jpeg';
    backgroundMap = L.tileLayer(url, {
        // The server has no tiles beyond this zoom level and outside of these bounds
        maxNativeZoom: 20,
        maxZoom: 22,
        bounds: [[45.398181, 5.140242], [48.230651, 11.47757]],
        // Lets the service worker (sw.js) read and cache the tiles
        crossOrigin: true
    });
    map.addLayer(backgroundMap);
}

function removeBackgroundMap() {
    map.removeLayer(backgroundMap)
}

function toggleBackgroundMap() {
    if (map.hasLayer(backgroundMap)) {
        map.removeLayer(backgroundMap)
    } else {
        backgroundMap.addTo(map)
    }
}

function chooseRandomPolygon() {
    // Don't ask for the city whose location is still being shown
    do {
        randomIndex = Math.floor(Math.random() * polygonLayers.length);
    } while (polygonLayers.length > 1 && polygonLayers[randomIndex] === lastAnswer);

    randomCity = polygonLayers[randomIndex];
    document.getElementById("randomCity").innerHTML = randomCity.name;
}

// Pop up the city to find in the middle of the map, then move it to its place below
function announceCity() {
    let question = document.getElementById("question");
    question.getAnimations().forEach(function (a) { a.cancel() });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let from = map.getContainer().getBoundingClientRect();
    let to = question.getBoundingClientRect();
    let distance = (from.top + from.height / 2) - (to.top + to.height / 2);
    // As large as fits on the screen
    let scale = Math.min(2, (window.innerWidth - 24) / to.width);
    let at = function (size) { return `translateY(${distance}px) scale(${size})` };

    question.animate([
        { transform: at(scale * 0.6), opacity: 0, easing: "ease-out" },
        { transform: at(scale * 1.08), opacity: 1, offset: 0.12 },
        { transform: at(scale), offset: 0.2 },
        { transform: at(scale), offset: 0.7, easing: "ease-in-out" },
        { transform: "none" }
    ], 1600);
}

function correctGuess() {
    showCorrectAnswer();
    polygonLayers.splice(randomIndex, 1);
    increasePoints(3);
}

function incorrectGuess(guessedLayer) {
    showIncorrectAnswer(guessedLayer);
    increasePoints(-1);
}

function showPoints() {
    container = document.getElementById("points");
    container.innerHTML = getPoints();
}

function showGuesses() {
    container = document.getElementById("guesses");
    container.innerHTML = getNumberOfGuesses();

}

function createClickHandler(feature, layer) {

    return function () {
        // Ignore clicks while the map moves to the last answer
        if (mapIsMoving) return;
        clearHighlights();

        increaseNumberOfGuesses();
        wasCorrectGuess = feature.properties.name === randomCity.name
        if (wasCorrectGuess) {
            correctGuess(layer);
        } else {
            incorrectGuess(layer);
        }
        showPoints();
        showGuesses();

        if (polygonLayers.length === 0) {
            endGame();
        } else {
            chooseRandomPolygon();
            announceCity();
        }
    }
}

function drawAll() {
    // load the polygons tile layer
    polygonLayers = []

    function onEachGeoJSON(feature, layer) {
        // layer.bindPopup("<strong>" + feature.properties.name + "</strong><br/>");
        
        polygonLayers.push(
            {
                "name": feature.properties.name,
                "layer": layer
            }
        );
        layer.on("click", createClickHandler(feature, layer))
    }

    return $.getJSON("polygons/polygons_ch.json",
        function(topology) {
            let layer = L.geoJson( 
                selectMunicipalities(topology), 
                {
                    onEachFeature: onEachGeoJSON,
                    fillColor: FOUND_COLOR,
                    color: BORDER_COLOR,
                    weight: 2,
                    fillOpacity: 0,
                }
            ).addTo(map);

            // Districts and Liechtenstein are too small to play on at the default zoom
            if (localStorage.getItem("gemeindeguessr.district")
                || localStorage.getItem("gemeindeguessr.area") === "li") {
                map.fitBounds(layer.getBounds(), { animate: false });
            }
        }
    )
}

function setMinimumTurnsRequired() {
    localStorage.setItem("gemeindeguessr.minimumTurnsRequired", polygonLayers.length);
}

function completeLoad() {
    drawAll()
        .then(chooseRandomPolygon)
        .then(setMinimumTurnsRequired)
        .then(waitForTiles)
        .then(hideLoadingScreen, showLoadingError);
}

// Wait for the map tiles in view, but not forever: the game is playable without them
function waitForTiles() {
    return new Promise(function (resolve) {
        if (!backgroundMap.isLoading()) resolve();
        backgroundMap.once("load", resolve);
        setTimeout(resolve, 8000);
    });
}

function hideLoadingScreen() {
    document.getElementById("loading").remove();
    announceCity();
}

function deleteAll() {
    polygonLayers.map(
        function (e) {
            map.removeLayer(e.layer)
        }
    )
}

// Show the right answer in yellow and the guess in red, until the next guess
function showIncorrectAnswer(guessedLayer) {
    lastAnswer = randomCity;
    highlight(guessedLayer, GUESS_COLOR);
    highlight(randomCity.layer, ANSWER_COLOR);
    separateLabels();
    moveToAnswer(randomCity.layer, guessedLayer);
}

function highlight(layer, highlightColor) {
    let { color, weight, fillColor, fillOpacity } = layer.options;
    highlightedLayers.push({
        layer: layer,
        style: { color, weight, fillColor, fillOpacity },
        label: addLabel(layer)
    });
    layer.setStyle({ color: highlightColor, fillColor: highlightColor, fillOpacity: 0.55 });
    // Keep the borders of the neighbours from covering the outline
    layer.bringToFront();
}

// Write the name in the middle of the commune, or of its largest part
function addLabel(layer) {
    let { type } = layer.feature.geometry;
    let parts = type === "MultiPolygon" ? layer.getLatLngs() : [layer.getLatLngs()];
    let size = function (part) {
        let bounds = L.latLngBounds(part[0]);
        return (bounds.getEast() - bounds.getWest()) * (bounds.getNorth() - bounds.getSouth());
    };
    let largest = parts.reduce(function (a, b) { return size(b) > size(a) ? b : a });

    return L.tooltip({ permanent: true, direction: "center", className: "city-label" })
        .setLatLng(L.PolyUtil.polygonCenter(largest[0], map.options.crs))
        .setContent(layer.feature.properties.name)
        .addTo(map);
}

// Move the two names apart vertically if they would overlap
function separateLabels() {
    let labels = highlightedLayers.map(function (e) { return e.label });
    if (labels.length < 2) return;

    let centers = labels.map(function (l) { return map.latLngToLayerPoint(l.getLatLng()) });
    let [a, b] = labels.map(function (l) { return l.getElement() });
    let distance = centers[1].subtract(centers[0]);
    let missing = (a.offsetHeight + b.offsetHeight) / 2 - Math.abs(distance.y);
    let overlapping = missing > 0 && Math.abs(distance.x) < (a.offsetWidth + b.offsetWidth) / 2;

    let shift = overlapping ? missing / 2 : 0;
    let direction = distance.y < 0 ? 1 : -1;
    labels[0].options.offset = L.point(0, direction * shift);
    labels[1].options.offset = L.point(0, -direction * shift);
    labels.forEach(function (l) { l.update() });
}

function clearHighlights() {
    highlightedLayers.forEach(function (e) {
        e.layer.setStyle(e.style);
        e.label.remove();
    });
    highlightedLayers = [];
    lastAnswer = undefined;
}

function moveToAnswer(answerLayer, guessedLayer) {
    // Any zoom input, such as trackpad momentum, would cancel the move
    mapIsMoving = true;
    setZoomInputEnabled(false);

    function finish() {
        mapIsMoving = false;
        setZoomInputEnabled(true);
    }

    // Let a zoom that is already in progress finish first
    setTimeout(function () {
        if (map.getBounds().contains(answerLayer.getBounds())) {
            finish();
        } else {
            map.once("moveend", finish);
            bringIntoFrame(answerLayer, guessedLayer);
        }
    }, 300);
}

function setZoomInputEnabled(enabled) {
    [map.scrollWheelZoom, map.doubleClickZoom].forEach(
        function (handler) { enabled ? handler.enable() : handler.disable() }
    );
}

// Show the answer together with the guess, without zooming in
function bringIntoFrame(answerLayer, guessedLayer) {
    map.flyToBounds(L.featureGroup([answerLayer, guessedLayer]).getBounds(), {
        padding: [20, 20],
        maxZoom: map.getZoom()
    });
}

function showCorrectAnswer() {
    randomCity.layer.setStyle({
        fillColor: FOUND_COLOR,
        color: BORDER_COLOR,
        weight: 1,
        fillOpacity: .5,
    });
}

function endGame() {
    window.location.href = "/end.html"
}

setUp()
completeLoad()

