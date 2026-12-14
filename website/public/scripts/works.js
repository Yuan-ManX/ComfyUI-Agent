export const works = [
  {
    name: "越过晨昏线",
    id: "orbit",
    category: "人像",
    seed: 26719,
    focus: "73%",
    prompt:
      "女宇航员在地球上空闭目迎接日出，透明球形头盔倒映蓝色地平线，金色阳光掠过侧脸。电影感近景，深空背景。",
    positive:
      "cinematic profile of an adult female astronaut at sunrise above Earth, eyes closed, spherical glass visor reflecting blue atmosphere, white spacesuit, amber rim light, deep black space, fine film grain",
  },
  {
    name: "落日行星",
    id: "dusk",
    category: "风景",
    seed: 59128,
    focus: "85%",
    prompt: "红披风旅人站在岩壁尽头，面对巨大的橙红色落日。群山在云海中层层隐去，逆光剪影，超广角远景。",
    positive:
      "epic wide angle landscape, lone traveler in a windswept vermilion cloak on the edge of a dark cliff, gigantic orange sun, volcanic mountains surrounded by clouds, atmospheric perspective, amber sunset, deep shadows",
  },
  {
    name: "潮汐之心",
    id: "tide",
    category: "数字艺术",
    seed: 80263,
    focus: "75%",
    prompt:
      "深海中漂浮的紫色水母，透明伞盖如玻璃般折射微光，纤细的触须随着洋流舒展。微距镜头，深黑背景。",
    positive:
      "bioluminescent translucent violet jellyfish, glass-like bell with iridescent folds, delicate trailing filaments, plankton, macro photography, ultraviolet rays, deep black ocean, ethereal glow",
  },
  {
    name: "霓虹回声",
    id: "echo",
    category: "人像",
    seed: 73182,
    focus: "70%",
    prompt:
      "银发飞行员回望远处的未来都市，黑色耳机亮起一圈薄荷绿的光。侧脸特写，风吹起发丝，远处的高楼笼罩在青色夜雾里。",
    positive:
      "cinematic close-up profile of an adult silver-haired pilot in black techwear, mint luminous over-ear headphones, flyaway hair, futuristic city at night, turquoise mist, rim light, detailed skin, shallow depth of field",
  },
  {
    name: "日落时分",
    id: "ember",
    tile: 0,
    category: "人像",
    seed: 7892,
    prompt: "一位穿橙色冲锋衣的短发女性向左望去，逆光穿过黑色发丝，天空笼罩着暖橙色余晖。胶片电影人像。",
    positive:
      "portrait of an adult woman in a bright orange technical jacket with windswept black bob, backlit by orange sunset, analog film look, fashion editorial",
  },
  {
    name: "大漠居所",
    id: "villa",
    tile: 7,
    category: "设计",
    seed: 38102,
    prompt: "沙漠峡谷里的清水混凝土住宅，日落在泳池上留下倒影，岩壁投下锋利阴影。广角建筑摄影。",
    positive:
      "modern minimalist architectural photography, concrete villa with pool in the desert, cacti, golden sandstone cliffs, warm angular shadows, reflections",
  },
  {
    name: "绒毛星球",
    id: "fuzz",
    tile: 2,
    category: "数字艺术",
    seed: 6035,
    prompt:
      "一只紫色绒毛小怪兽睁大眼睛望向镜头，头顶两只小角，柔和的紫罗兰背景，细腻的毛发和立体棚拍光。",
    positive:
      "cute lilac shaggy designer toy monster, big googly eyes, little horn tufts, purple backdrop, 3D render, fluffy tactile hairs, soft studio light",
  },
  {
    name: "月下山海",
    id: "moon",
    tile: 1,
    category: "风景",
    seed: 45992,
    prompt: "青黛色山峰在云雾里若隐若现，一轮满月升到山脊上空，红衣旅人独自立在山谷前。东方奇幻山水。",
    positive:
      "fantasy matte painting, teal mountains and mist, luminous ivory full moon, single person in red on a hill, filmic epic landscape",
  },
  {
    name: "琥珀光谱",
    id: "amber",
    tile: 3,
    category: "设计",
    seed: 21564,
    prompt: "方形琥珀玻璃香水瓶立在深色岩石上。日光透过橄榄叶在浅色背景中留下金色光斑，精致的商业静物。",
    positive:
      "amber glass perfume bottle with round black cap balanced on dark volcanic rocks, olive leaves, warm sunlight caustics, beige wall, high-end advertising photography",
  },
  {
    name: "雨夜漫游",
    id: "rain",
    tile: 4,
    category: "风景",
    seed: 9870,
    prompt: "雨中的未来东京街巷，撑伞的人走向远处，樱花与紫红色霓虹交错，积水倒映街灯。",
    positive:
      "cinematic rainy Tokyo at night, lone person with umbrella, neon magenta and electric blue signs, sakura, wet pavement, reflections, bokeh",
  },
  {
    name: "海底星尘",
    id: "drift",
    tile: 5,
    category: "数字艺术",
    seed: 71583,
    prompt: "橙红色的发光水母缓缓展开触须，深蓝水域中点点浮游生物如星尘环绕。",
    positive:
      "glowing coral orange jellyfish floating in navy blue water, translucent glowing tentacles and tiny points of light, high contrast aquatic macro",
  },
  {
    name: "盛夏列车",
    id: "summer",
    tile: 6,
    category: "风景",
    seed: 30521,
    prompt: "红色列车驶进夏日的山谷，蓝天下白云高耸，铁轨旁开满黄色小花，手绘动画场景。",
    positive:
      "hand painted illustration of a small red train winding through summer hills, yellow wildflowers, green meadows, towering white clouds, vivid blue sky",
  },
]
export function draft(work) {
  const size = work.tile === undefined ? [1280, 720] : [1152, 768]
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
        steps: 30,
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
