export const works = [
  {
    id: "orbit",
    category: 1,
    seed: 26719,
    focus: "73%",
    positive:
      "cinematic profile of an adult female astronaut at sunrise above Earth, eyes closed, spherical glass visor reflecting blue atmosphere, white spacesuit, amber rim light, deep black space, fine film grain",
  },
  {
    id: "dusk",
    category: 2,
    seed: 59128,
    focus: "85%",
    positive:
      "epic wide angle landscape, lone traveler in a windswept vermilion cloak on the edge of a dark cliff, gigantic orange sun, volcanic mountains surrounded by clouds, atmospheric perspective, amber sunset, deep shadows",
  },
  {
    id: "tide",
    category: 3,
    seed: 80263,
    focus: "75%",
    positive:
      "bioluminescent translucent violet jellyfish, glass-like bell with iridescent folds, delicate trailing filaments, plankton, macro photography, ultraviolet rays, deep black ocean, ethereal glow",
  },
  {
    id: "echo",
    category: 1,
    seed: 73182,
    focus: "70%",
    positive:
      "cinematic close-up profile of an adult silver-haired pilot in black techwear, mint luminous over-ear headphones, flyaway hair, futuristic city at night, turquoise mist, rim light, detailed skin, shallow depth of field",
  },
  {
    id: "ember",
    tile: 0,
    category: 1,
    seed: 7892,
    positive:
      "portrait of an adult woman in a bright orange technical jacket with windswept black bob, backlit by orange sunset, analog film look, fashion editorial",
  },
  {
    id: "villa",
    tile: 7,
    category: 4,
    seed: 38102,
    positive:
      "modern minimalist architectural photography, concrete villa with pool in the desert, cacti, golden sandstone cliffs, warm angular shadows, reflections",
  },
  {
    id: "fuzz",
    tile: 2,
    category: 3,
    seed: 6035,
    positive:
      "cute lilac shaggy designer toy monster, big googly eyes, little horn tufts, purple backdrop, 3D render, fluffy tactile hairs, soft studio light",
  },
  {
    id: "moon",
    tile: 1,
    category: 2,
    seed: 45992,
    positive:
      "fantasy matte painting, teal mountains and mist, luminous ivory full moon, single person in red on a hill, filmic epic landscape",
  },
  {
    id: "amber",
    tile: 3,
    category: 4,
    seed: 21564,
    positive:
      "amber glass perfume bottle with round black cap balanced on dark volcanic rocks, olive leaves, warm sunlight caustics, beige wall, high-end advertising photography",
  },
  {
    id: "rain",
    tile: 4,
    category: 2,
    seed: 9870,
    positive:
      "cinematic rainy Tokyo at night, lone person with umbrella, neon magenta and electric blue signs, sakura, wet pavement, reflections, bokeh",
  },
  {
    id: "drift",
    tile: 5,
    category: 3,
    seed: 71583,
    positive:
      "glowing coral orange jellyfish floating in navy blue water, translucent glowing tentacles and tiny points of light, high contrast aquatic macro",
  },
  {
    id: "summer",
    tile: 6,
    category: 2,
    seed: 30521,
    positive:
      "hand painted illustration of a small red train winding through summer hills, yellow wildflowers, green meadows, towering white clouds, vivid blue sky",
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
export function draft(work, ratio = work.tile === undefined ? "16:9" : "3:2", steps = 30) {
  const size = sizes[ratio]
  return {
    1: { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "" } },
    2: {
      class_type: "CLIPTextEncode",
      _meta: { title: "Positive" },
      inputs: { text: work.positive, clip: ["1", 1] },
    },
    3: {
      class_type: "CLIPTextEncode",
      _meta: { title: "Negative" },
      inputs: { text: "low quality, blurry, text, watermark", clip: ["1", 1] },
    },
    4: { class_type: "EmptyLatentImage", inputs: { width: size[0], height: size[1], batch_size: 1 } },
    5: {
      class_type: "KSampler",
      inputs: {
        model: ["1", 0],
        positive: ["2", 0],
        negative: ["3", 0],
        latent_image: ["4", 0],
        seed: work.seed,
        steps,
        cfg: 7,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: 1,
      },
    },
    6: { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } },
    7: {
      class_type: "SaveImage",
      inputs: { images: ["6", 0], filename_prefix: "ComfyUI-Agent-" + work.id },
    },
  }
}
