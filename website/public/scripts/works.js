export const works = [
  {
    id: "orbit",
    category: 1,
    focus: "73%",
  },
  {
    id: "dusk",
    category: 2,
    focus: "85%",
  },
  {
    id: "tide",
    category: 3,
    focus: "75%",
  },
  {
    id: "echo",
    category: 1,
    focus: "70%",
  },
  {
    id: "ember",
    tile: 0,
    category: 1,
  },
  {
    id: "villa",
    tile: 7,
    category: 4,
  },
  {
    id: "fuzz",
    tile: 2,
    category: 3,
  },
  {
    id: "moon",
    tile: 1,
    category: 2,
  },
  {
    id: "amber",
    tile: 3,
    category: 4,
  },
  {
    id: "rain",
    tile: 4,
    category: 2,
  },
  {
    id: "drift",
    tile: 5,
    category: 3,
  },
  {
    id: "summer",
    tile: 6,
    category: 2,
  },
]
export const featured = [0, 1, 2, 3, 5, 8, 9, 11]
export function artworkUrl(work) {
  const file = work.tile === undefined ? work.id : work.tile < 4 ? "gallery" : "gallery2"
  return "./assets/" + file + ".webp"
}
export const sizes = {
  "16:9": [1280, 720],
  "3:2": [1152, 768],
  "4:3": [1152, 864],
  "1:1": [1024, 1024],
  "3:4": [864, 1152],
  "9:16": [720, 1280],
}
