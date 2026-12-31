// Draw the borders of all Swiss communes in the background
function drawBorders(topology) {
    let geometries = topology.objects.municipalities.geometries.filter(
        ({ properties }) => properties.canton !== "li"
    );
    // Every border only once, although it belongs to two communes
    let borders = topojson.mesh(topology, { type: "GeometryCollection", geometries: geometries });

    // Same projection as the map in the game (Web Mercator), at about 2000 units wide
    let scale = 25000;
    let project = ([lng, lat]) => [
        Math.round(scale * lng * Math.PI / 180),
        Math.round(-scale * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)))
    ];
    let lines = borders.coordinates.map((line) => line.map(project));

    let svg = document.getElementById("borders");
    let path = svg.querySelector("path");
    path.setAttribute("d", lines.map((line) => "M" + line.join("L")).join(""));
    let { x, y, width, height } = path.getBBox();
    svg.setAttribute("viewBox", [x, y, width, height].join(" "));
    svg.classList.add("drawn");
}

// On the start page, this also downloads the polygons into the browser cache for the game
fetch("polygons/polygons_ch.json")
    .then((response) => response.json())
    .then(drawBorders)
    .catch(() => {});
