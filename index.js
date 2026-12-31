function saveSelection() {
    let area = document.getElementById("selectArea")
    localStorage.setItem("gemeindeguessr.area", area.value);

    // Empty when playing on the full canton
    let district = document.getElementById("selectDistrict");
    localStorage.setItem("gemeindeguessr.district", district.value);
    localStorage.setItem("gemeindeguessr.districtName",
        district.value ? district.selectedOptions[0].text : "");
    localStorage.setItem("gemeindeguessr.running", true);
}

function start() {
    saveSelection();
    window.location.href = "/running.html"
}

// Multiplayer, see multiplayer.js
function createRoom() {
    saveSelection();
    // Without letters and digits that look alike
    let alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => alphabet[n % 32]).join("");
    sessionStorage.setItem("gemeindeguessr.hostOf", code);
    window.location.href = "/running.html?room=" + code;
}

function joinWithCode(event) {
    event.preventDefault();
    let code = document.getElementById("joinCode").value.trim().toUpperCase();
    if (code) window.location.href = "/running.html?room=" + encodeURIComponent(code);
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

// Cache the map tiles locally, see sw.js
if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
}
