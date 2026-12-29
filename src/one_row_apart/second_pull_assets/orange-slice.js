"use strict";

// A proof crop through the cut fruit and the dark leaf, using the four
// readings from the bundled Madder / Indigo strip on Oat cover.
const OrangeSlice = (card => ({
  ...card,
  version: 3,
  crop: {x: 83, y: 33},
  settings: {...card.settings, screen: "stipple", recipe: {
    format: "second-pull-recipe", version: 1,
    firstInk: "Madder", secondInk: "Indigo", stockName: "Oat cover",
    colours: {stock: "#f3e6cf", first: "#c46253", second: "#59677e", both: "#684253"},
  }},
}))(typeof module !== "undefined" && module.exports ? require("./market-oranges.js") : MarketOranges);
if (typeof module !== "undefined" && module.exports) module.exports = OrangeSlice;
