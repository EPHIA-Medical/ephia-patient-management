// ═══════════════════ Body-region charts ═══════════════════
//
// Every chart is a square line drawing (SVG), so a point's x/y stay "percent of a
// square box" exactly like on the face. A point stores its chart in `v`; points
// without `v` belong to the face, so documents from before regions existed keep
// working unchanged. face.svg is a potrace vectorisation of the original face
// PNG (FACE_IMAGE_B64), so it stays sharp when zoomed.

import { FACE_IMAGE_B64 } from "../../constants";
import faceSvg from "./charts/face.svg?raw";
import profileSvg from "./charts/profile.svg?raw";
import headBackSvg from "./charts/head_back.svg?raw";
import neckSvg from "./charts/neck.svg?raw";
import handsBackSvg from "./charts/hands_back.svg?raw";
import handsPalmSvg from "./charts/hands_palm.svg?raw";
import axillaeSvg from "./charts/axillae.svg?raw";
import faceFrontSvg from "./charts/face_front.svg?raw";
import headLeftSvg from "./charts/head_left.svg?raw";
import headRightSvg from "./charts/head_right.svg?raw";
import headRearSvg from "./charts/head_rear.svg?raw";
import headTopSvg from "./charts/head_top.svg?raw";
import axillaLeftSvg from "./charts/axilla_left.svg?raw";
import axillaRightSvg from "./charts/axilla_right.svg?raw";
import handBackLeftSvg from "./charts/hand_back_left.svg?raw";
import handBackRightSvg from "./charts/hand_back_right.svg?raw";
import handPalmLeftSvg from "./charts/hand_palm_left.svg?raw";
import handPalmRightSvg from "./charts/hand_palm_right.svg?raw";
import footTopLeftSvg from "./charts/foot_top_left.svg?raw";
import footTopRightSvg from "./charts/foot_top_right.svg?raw";
import footSoleLeftSvg from "./charts/foot_sole_left.svg?raw";
import footSoleRightSvg from "./charts/foot_sole_right.svg?raw";

const svgUrl = (svg) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);

// Two generations of drawings. A point's x/y only mean something on the drawing
// it was placed on, so a drawing is never swapped under an existing id:
//   - `legacy` charts are the first generation. Documents that carry points on
//     them keep showing exactly these drawings; they are no longer offered for
//     new points (see pickerCharts).
//   - Second-generation charts have their own ids and name the legacy chart they
//     stand in for in `replaces`.
// "face" must stay the id of the first face: points without `v` belong to it.
export const DEFAULT_VIEW = "face_front";

export const CHARTS = [
  { id: "face_front", label: "Gesicht", src: svgUrl(faceFrontSvg), photo: true, replaces: "face" },
  { id: "head_left", label: "Kopf links", src: svgUrl(headLeftSvg), replaces: "profile" },
  { id: "head_right", label: "Kopf rechts", src: svgUrl(headRightSvg), replaces: "profile" },
  { id: "head_rear", label: "Hinterkopf", src: svgUrl(headRearSvg), replaces: "head_back" },
  { id: "head_top", label: "Kopf von oben", src: svgUrl(headTopSvg) },
  { id: "neck", label: "Hals & Dekolleté", src: svgUrl(neckSvg) },
  { id: "axilla_left", label: "Achsel links", src: svgUrl(axillaLeftSvg), replaces: "axillae" },
  { id: "axilla_right", label: "Achsel rechts", src: svgUrl(axillaRightSvg), replaces: "axillae" },
  { id: "hand_back_left", label: "Handrücken links", src: svgUrl(handBackLeftSvg), replaces: "hands_back" },
  { id: "hand_back_right", label: "Handrücken rechts", src: svgUrl(handBackRightSvg), replaces: "hands_back" },
  { id: "hand_palm_left", label: "Handfläche links", src: svgUrl(handPalmLeftSvg), replaces: "hands_palm" },
  { id: "hand_palm_right", label: "Handfläche rechts", src: svgUrl(handPalmRightSvg), replaces: "hands_palm" },
  { id: "foot_top_left", label: "Fußrücken links", src: svgUrl(footTopLeftSvg) },
  { id: "foot_top_right", label: "Fußrücken rechts", src: svgUrl(footTopRightSvg) },
  { id: "foot_sole_left", label: "Fußsohle links", src: svgUrl(footSoleLeftSvg) },
  { id: "foot_sole_right", label: "Fußsohle rechts", src: svgUrl(footSoleRightSvg) },
  // First generation, kept for the documents drawn on them
  { id: "face", label: "Gesicht", src: svgUrl(faceSvg), png: FACE_IMAGE_B64, photo: true, legacy: true },
  { id: "profile", label: "Profil", src: svgUrl(profileSvg), legacy: true },
  { id: "head_back", label: "Hinterkopf & Nacken", src: svgUrl(headBackSvg), legacy: true },
  { id: "hands_back", label: "Handrücken", src: svgUrl(handsBackSvg), legacy: true },
  { id: "hands_palm", label: "Handflächen", src: svgUrl(handsPalmSvg), legacy: true },
  { id: "axillae", label: "Achseln", src: svgUrl(axillaeSvg), legacy: true },
];

const BY_ID = Object.fromEntries(CHARTS.map((c) => [c.id, c]));

export const chartById = (id) => BY_ID[id] || BY_ID.face;

// Which chart a point belongs to (absent or unknown `v` = the first face)
export const markerView = (m) => (m && BY_ID[m.v] ? m.v : "face");

// A patient photo stands in for the drawn face, of either generation
export const isPhotoView = (id) => !!chartById(id).photo;

// Image to draw for a chart; a patient photo replaces the drawn face only
export const chartImage = (id, facePhoto) => (isPhotoView(id) && facePhoto ? facePhoto : chartById(id).src);

// Charts that carry points, in menu order; the current face when there are none
export function usedViews(markers) {
  const used = new Set((markers || []).map(markerView));
  const list = CHARTS.filter((c) => used.has(c.id)).map((c) => c.id);
  return list.length ? list : [DEFAULT_VIEW];
}

// Charts offered in the editor. A first-generation chart shows only while the
// document has points on it, and then hides the drawings that replace it, so one
// document never mixes two drawings of the same region.
export function pickerCharts(markers) {
  const used = new Set((markers || []).map(markerView));
  return CHARTS.filter((c) => (c.legacy ? used.has(c.id) : !(c.replaces && used.has(c.replaces))));
}

// PNG of a chart for the PDF (html2canvas drops SVG images in some browsers).
// The face already has a PNG; the others are rasterised once and cached.
const pngCache = {};
export function chartPng(id, size = 800) {
  const c = chartById(id);
  if (c.png) return Promise.resolve(c.png);
  if (pngCache[id]) return pngCache[id];
  pngCache[id] = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, 0, 0, size, size);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(c.src);
    img.src = c.src;
  });
  return pngCache[id];
}
