/** Link to our own Wells map, centred and zoomed on one well with its legs drawn and its card open (WellsHome reads `focus`). */
export const wellOnMapUrl = (id: string) => `/wells?seg=all&sel=${encodeURIComponent(id)}&focus=1`;
