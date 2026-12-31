function start() {
    localStorage.setItem("gemeindeguessr.points", 0);
    localStorage.setItem("gemeindeguessr.guesses", 0);

    let area = document.getElementById("selectArea")
    localStorage.setItem("gemeindeguessr.area", area.value);

    // Empty when playing on the full canton
    let district = document.getElementById("selectDistrict");
    localStorage.setItem("gemeindeguessr.district", district.value);
    localStorage.setItem("gemeindeguessr.districtName",
        district.value ? district.selectedOptions[0].text : "");
    localStorage.setItem("gemeindeguessr.running", true);

    window.location.href = "/running.html"
}

// Offer the subdivisions of the selected canton, defaulting to the full canton
function updateDistricts() {
    let area = document.getElementById("selectArea");
    let select = document.getElementById("selectDistrict");
    let districts = DISTRICTS[area.value] || [];

    select.replaceChildren(new Option("Ganzer Kanton", ""));
    districts.forEach(([id, name]) => select.add(new Option(name, id)));
    select.hidden = districts.length === 0;
}

document.getElementById("selectArea").addEventListener("change", updateDistricts);
// The browser may restore an earlier canton selection when navigating back
window.addEventListener("pageshow", updateDistricts);

// Download the polygons into the browser cache while the player is choosing
fetch("polygons/polygons_ch.json").catch(() => {});

// Cache the map tiles locally, see sw.js
if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
}
