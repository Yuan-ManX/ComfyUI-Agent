export const ideas = [
  {
    id: "echo",
    name: "霓虹回声",
    category: "人像",
    seed: 73182,
    prompt:
      "银发飞行员回望远处的未来都市，黑色耳机亮起一圈薄荷绿的光。侧脸特写，风吹起发丝，远处的高楼笼罩在青色夜雾里。",
    focus: "70%",
  },
  {
    id: "dusk",
    name: "落日行星",
    category: "风景",
    seed: 59128,
    prompt: "红披风旅人站在岩壁尽头，面对巨大的橙红色落日。群山在云海中层层隐去，逆光剪影，超广角远景。",
    focus: "85%",
  },
  {
    id: "fuzz",
    name: "绒毛星球",
    category: "数字艺术",
    seed: 6035,
    tile: 2,
    prompt:
      "一只紫色绒毛小怪兽睁大眼睛望向镜头，头顶两只小角，柔和的紫罗兰背景，细腻的毛发和立体棚拍光。",
  },
  {
    id: "amber",
    name: "琥珀光谱",
    category: "设计",
    seed: 21564,
    tile: 3,
    prompt: "方形琥珀玻璃香水瓶立在深色岩石上。日光透过橄榄叶在浅色背景中留下金色光斑，精致的商业静物。",
  },
  {
    id: "moon",
    name: "月下山海",
    category: "风景",
    seed: 45992,
    tile: 1,
    prompt: "青黛色山峰在云雾里若隐若现，一轮满月升到山脊上空，红衣旅人独自立在山谷前。东方奇幻山水。",
  },
  {
    id: "orbit",
    name: "越过晨昏线",
    category: "人像",
    seed: 26719,
    prompt:
      "女宇航员在地球上空闭目迎接日出，透明球形头盔倒映蓝色地平线，金色阳光掠过侧脸。电影感近景，深空背景。",
    focus: "73%",
  },
  {
    id: "ember",
    name: "电影感人像",
    category: "人像",
    seed: 7892,
    tile: 0,
    prompt: "一位穿橙色冲锋衣的短发女性向左望去，逆光穿过黑色发丝，天空笼罩着暖橙色余晖。胶片电影人像。",
  },
  {
    id: "rain",
    name: "雨夜漫游",
    category: "风景",
    seed: 9870,
    tile: 4,
    prompt: "雨中的未来东京街巷，撑伞的人走向远处，樱花与紫红色霓虹交错，积水倒映街灯。",
  },
  {
    id: "drift",
    name: "海底星尘",
    category: "数字艺术",
    seed: 71583,
    tile: 5,
    prompt: "橙红色的发光水母缓缓展开触须，深蓝水域中点点浮游生物如星尘环绕。",
  },
  {
    id: "villa",
    name: "大漠居所",
    category: "设计",
    seed: 38102,
    tile: 7,
    prompt: "沙漠峡谷里的清水混凝土住宅，日落在泳池上留下倒影，岩壁投下锋利阴影。广角建筑摄影。",
  },
  {
    id: "tide",
    name: "潮汐之心",
    category: "数字艺术",
    seed: 80263,
    prompt:
      "深海中漂浮的紫色水母，透明伞盖如玻璃般折射微光，纤细的触须随着洋流舒展。微距镜头，深黑背景。",
    focus: "75%",
  },
  {
    id: "summer",
    name: "盛夏列车",
    category: "风景",
    seed: 30521,
    tile: 6,
    prompt: "红色列车驶进夏日的山谷，蓝天下白云高耸，铁轨旁开满黄色小花，手绘动画场景。",
  },
]

export type Idea = (typeof ideas)[number]
