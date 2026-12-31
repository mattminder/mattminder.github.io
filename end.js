function fillFromStorage(id, storageKey, transformation) {
    let result = localStorage.getItem("gemeindeguessr." + storageKey);
    let element = document.getElementById(id);

    if (transformation) {
        element.innerHTML = transformation(result);
    } else {
        element.innerHTML = result;
    }
}

function fill() {
    fillFromStorage("finalTime", "time");
    fillFromStorage("finalFound", "found", function (found) {
        return found + " / " + localStorage.getItem("gemeindeguessr.total");
    });
    fillFromStorage("finalMistakes", "mistakes");
    fillFromStorage("areaName", "area", function (area) {
        let districtName = localStorage.getItem("gemeindeguessr.districtName");
        return area.toUpperCase() + (districtName ? " – " + districtName : "");
    });
}

function goBack() {
    window.location.href = "/"
}

fill();