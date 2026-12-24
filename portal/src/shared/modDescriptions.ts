export interface ModDescriptionEntry {
  zh: string;
  en: string;
}

/**
 * Built-in concise bilingual descriptions for the server's 13 core mods.
 * Newly added Modrinth mods automatically fall back to Modrinth API descriptions cached in KV.
 */
export const BUILTIN_MOD_DESCRIPTIONS: Record<string, ModDescriptionEntry> = {
  "minecraft-transit-railway": {
    zh: "MTR 核心模組：鐵路軌道、列車、車站與自動化班次系統",
    en: "MTR core mod: railway tracks, trains, stations & automated transit"
  },
  "mtr-ante": {
    zh: "ANTE 擴充：自訂列車極速、軌道傾角與高階外觀渲染",
    en: "ANTE addon: custom train top speeds, canted rails & advanced rendering"
  },
  "fangsu-mtr-addon": {
    zh: "方素擴充：車廂動態 LCD、車站廣播與彎道站台幕門",
    en: "FangSu addon: in-train LCD displays, announcements & curved platforms"
  },
  jcm: {
    zh: "JCM 擴充：港鐵風格站牌、閘機、乘客資訊屏與車站設備",
    en: "Joban Client Mod: MTR signage, ticket gates, PIDS & station props"
  },
  "station-decoration": {
    zh: "MSD 車站裝飾：天橋、指示牌、欄杆與多款車站建築方塊",
    en: "MSD Station Decoration: footbridges, signage, railings & station blocks"
  },
  "reality-city-construction": {
    zh: "RCC 城市建築：馬路、交通燈、街景與現代城市設施方塊",
    en: "RCC urban building: roads, traffic lights & modern city infrastructure"
  },
  "the-tube": {
    zh: "The Tube 倫敦地鐵：經典圓標、車站瓷磚與英式地鐵裝飾",
    en: "London Underground addon: iconic roundels, tiles & Tube station decor"
  },
  "slideshow-fabric": {
    zh: "Slideshow 投影圖片：支援於車站與商場內投放自訂線上圖片",
    en: "In-game image projector for station posters, ads & custom displays"
  },
  "sound-physics-remastered": {
    zh: "Sound Physics 物理混響音效：模擬車站大堂與隧道真實回音",
    en: "Realistic acoustic reverb & tunnel sound physics for trains and stations"
  },
  paxi: {
    zh: "Paxi 資源包自動載入器：進遊戲自動套用伺服器必備資源包",
    en: "Automatic resource pack loader for required server packs on launch"
  },
  "fabric-api": {
    zh: "Fabric API 前置函式庫：所有 Fabric 模組運作必需核心",
    en: "Core Fabric API library required by Fabric mods"
  },
  "architectury-api": {
    zh: "Architectury API 前置函式庫：MTR 等跨平台模組必需依賴",
    en: "Cross-platform API library required by MTR and related mods"
  },
  "yungs-api": {
    zh: "YUNG's API 前置函式庫：供 Paxi 資源包載入器運作所需",
    en: "Shared API library required by Paxi resource pack loader"
  }
};

export function getBuiltinModDescription(slug: string): ModDescriptionEntry | undefined {
  return BUILTIN_MOD_DESCRIPTIONS[slug.toLowerCase()];
}
