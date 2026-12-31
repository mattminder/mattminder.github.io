var map;
var polygonLayers;
var randomCity;
var randomIndex;
var backgroundMap;
var backgroundMapIsShowing;
var points;
var answerIsShowing = false;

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
            return (area === "ch" || properties.canton === area)
                && (!district || properties.district === district);
        }
    );
    return topojson.feature(topology, { type: "GeometryCollection", geometries: geometries });
}

function setUp() {
    // Create map and attach id to element with id "mapid"
    map = L.map('mapid').setView([46.6, 8.5], 8);
    showPoints();

    // add openstreetmap-tiles in the background
    addBackgroundMap()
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
    randomIndex = Math.floor(Math.random() * polygonLayers.length);
    randomCity = polygonLayers[randomIndex];
    document.getElementById("randomCity").innerHTML = randomCity.name;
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
        // Ignore clicks until the next city is asked
        if (answerIsShowing) return;
        answerIsShowing = true;

        increaseNumberOfGuesses();
        wasCorrectGuess = feature.properties.name === randomCity.name
        if (wasCorrectGuess) {
            correctGuess(layer);
        } else {
            incorrectGuess(layer);
        }
        showPoints();
        showGuesses();

        // Leave more time to look at the right answer after a wrong guess
        setTimeout(nextCityQueuer(wasCorrectGuess), wasCorrectGuess ? 1500 : 4000);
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
                    fillColor: '#e2e2e2ff',
                    color: '#e2e2e2ff',
                    weight: 2,
                    fillOpacity: 0,
                }
            ).addTo(map);

            // Districts are too small to play on at the default zoom
            if (localStorage.getItem("gemeindeguessr.district")) {
                map.fitBounds(layer.getBounds(), { animate: false });
            }
        }
    )
}

function setMinimumTurnsRequired() {
    localStorage.setItem("gemeindeguessr.minimumTurnsRequired", polygonLayers.length);
}

function completeLoad() {
    drawAll().then(chooseRandomPolygon).then(setMinimumTurnsRequired);
    
}

function deleteAll() {
    polygonLayers.map(
        function (e) {
            map.removeLayer(e.layer)
        }
    )
}

function showIncorrectAnswer(guessedLayer) {
    randomCity.layer.setStyle({fillColor: '#FF0000', fillOpacity: 1, color: '#FF0000'});

    // Any zoom input, such as trackpad momentum, would cancel the move to the answer
    setZoomInputEnabled(false);
    // Let a zoom that is already in progress finish first
    setTimeout(function () { bringIntoFrame(randomCity.layer, guessedLayer) }, 300);
}

function setZoomInputEnabled(enabled) {
    [map.scrollWheelZoom, map.doubleClickZoom].forEach(
        function (handler) { enabled ? handler.enable() : handler.disable() }
    );
}

// If the answer is out of frame, show it together with the guess, without zooming in
function bringIntoFrame(answerLayer, guessedLayer) {
    if (!map.getBounds().contains(answerLayer.getBounds())) {
        map.flyToBounds(L.featureGroup([answerLayer, guessedLayer]).getBounds(), {
            padding: [20, 20],
            maxZoom: map.getZoom()
        });
    }
}

function showCorrectAnswer() {
    randomCity.layer.setStyle({
        fillColor: '#e2e2e2ff',
        color: '#e2e2e2ff',
        weight: 1,
        fillOpacity: .5,
    });
}

function nextCityQueuer(correctGuess) {

    return function () {
        answerIsShowing = false;
        setZoomInputEnabled(true);
        if (polygonLayers.length === 0) {
            endGame();
        };
        if (!correctGuess) {
            randomCity.layer.setStyle({fillColor: '#e2e2e2ff', fillOpacity: 0, color: '#e2e2e2ff'});
        };
        chooseRandomPolygon();
    }
}

function endGame() {
    window.location.href = "/end.html"
}

setUp()
completeLoad()

