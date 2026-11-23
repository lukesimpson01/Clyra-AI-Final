import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { ChartBlock, parseChartSpec } from "../src/components/chat/ChartBlock";
import fs from "node:fs";
const bad = ["nope", "{}", '{"type":"bar","data":[{"label":"a","value":1}]}', '{"type":"x","data":[]}', '{"type":"bar","data":[{"label":"a","value":"z"},{"label":"b","value":2}]}'];
console.log("rejects:", bad.map((b) => parseChartSpec(b) === null));
const specs = [
  '{"type":"bar","title":"Revenue by quarter","unit":"$","source":"Company reports","data":[{"label":"Q1","value":120},{"label":"Q2","value":180},{"label":"Q3","value":150},{"label":"Q4","value":240}]}',
  '{"type":"line","title":"Users over time","data":[{"label":"2020","value":10},{"label":"2021","value":25},{"label":"2022","value":22},{"label":"2023","value":48},{"label":"2024","value":70}]}',
  '{"type":"pie","title":"Share","unit":"%","data":[{"label":"Apple","value":45},{"label":"Samsung","value":30},{"label":"Other","value":25}]}',
];
const html = specs.map((s) => renderToString(createElement(ChartBlock, { spec: parseChartSpec(s)! }))).join("");
fs.writeFileSync("/private/tmp/claude-501/charts.html", html);
console.log("ok", html.length);
