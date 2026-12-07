import data26_2 from "./catalog-data-26.2.mjs";
import data26_3 from "./catalog-data-26.3.mjs";

export const versions = Object.freeze(["26.3", "26.2"]);

const catalogs = Object.freeze({ "26.2": data26_2, "26.3": data26_3 });

function catalogFor(version) {
    return Object.hasOwn(catalogs, version) ? catalogs[version] : catalogs[versions[0]];
}

export function itemsFor(version) {
    return catalogFor(version).items;
}

export function enchantmentsFor(version) {
    return catalogFor(version).enchantments;
}

export function attributesFor(version) {
    return catalogFor(version).attributes;
}

export function componentsFor(version) {
    return catalogFor(version).components;
}

export function trimPatternsFor(version) {
    return catalogFor(version).trimPatterns;
}

export function trimMaterialsFor(version) {
    return catalogFor(version).trimMaterials;
}