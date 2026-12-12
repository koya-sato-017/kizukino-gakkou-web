/** 表記揺れの正規化マップ */
const NORMALIZE_MAP: [RegExp, string][] = [
  [/事は/g, "ことは"],
  [/の事/g, "のこと"],
  [/コンビニに学べ！/g, "コンビニから学べ"],
  [/コンビニから学ぼう/g, "コンビニから学べ"],
  [/もう一度みたい/g, "もう一度観たい"],
  [/パラレルワーク（複業）革命/g, "パラレルワーク革命"],
  [/パラレルワーク革命#/g, "パラレルワーク革命"],
  [/もっとやさしいWEB\s*3/g, "もっとやさしいWEB3"],
  [/もっとやさしいWEB\s*３/g, "もっとやさしいWEB3"],
  [/2026年の必須教養/g, "2026年の「必須教養」"],
  [/SCOP文化を語る$/g, "SCOP文化を語ろう"],
  [/一緒にしてはならない$/g, "一緒にしてはならない話"],
  [/パラレルワーク（複業）への筋道/g, "パラレルワークへの筋道"],
  [/複業（パラレルワーク）/g, "複業2024"],
  [/時間泥棒に気をつけろ！/g, "時間泥棒に気をつけろ"],
];

/** シリーズ名を正規化 */
function normalizeSeriesName(name: string): string {
  let normalized = name.trim();
  for (const [pattern, replacement] of NORMALIZE_MAP) {
    normalized = normalized.replace(pattern, replacement);
  }
  return normalized;
}

// 概要でも連続企画と確認したシリーズ。少数回の新企画も一覧へ出す。
const FEATURED_SERIES = new Set([
  "歴史の主役から学ぶ",
  "私の2026",
  "2026年ヒットから読み解く",
  "実感なき景気拡大の正体と、突破する知恵",
  "新規事業の「裏」教科書",
]);

export function shouldShowSeries(name: string, publicEpisodeCount: number): boolean {
  return (
    publicEpisodeCount > 0 &&
    (publicEpisodeCount >= 5 || FEATURED_SERIES.has(name))
  );
}

const SERIES_PART = /^(?:(?:第\s*)?[\d一二三四五六七八九十百]+(?:回)?|最終回)(?:[〜~]|\s|$)/;

/** 最近の連続企画。副題が変わった回も同じ名称へまとめる。 */
const RECENT_SERIES_PATTERNS: [RegExp, string][] = [
  [
    /^2026年ヒット(?:商品|潮流)?から読み解く(?:「仕事と生き方の設計図」)?!?\s*(.*)$/,
    "2026年ヒットから読み解く",
  ],
  [
    /^[「『]?実感なき景気拡大[」』]?の正体と(?:私たちが進む道|、?突破する知恵)\s*(.*)$/,
    "実感なき景気拡大の正体と、突破する知恵",
  ],
  [
    /^新規事業の「裏」教科書\s*(.*)$/,
    "新規事業の「裏」教科書",
  ],
  [/^私の学び\s*(.*)$/, "私の学び"],
];

/** タイトルからシリーズ名を抽出 */
export function extractSeriesName(title: string): string | null {
  // 【XXX】の後のテキストを取得
  const bracketMatch = title.match(/[【〖]([^】〗]+)[】〗](.+)/);
  if (!bracketMatch) return null;

  // この企画は連番が本文ではなく括弧内にある。告知など本文だけの言及は含めない。
  const bracketName = bracketMatch[1].normalize("NFKC").replace(/\s+/g, "");
  if (/^あんな時代もあったね[、,]?と\d*$/.test(bracketName)) {
    return "あんな時代もあったね、と";
  }

  const content = bracketMatch[2];
  const normalizedContent = content.normalize("NFKC").trim();

  for (const [pattern, name] of RECENT_SERIES_PATTERNS) {
    const match = normalizedContent.match(pattern);
    if (match && SERIES_PART.test(match[1].trim())) return name;
  }

  // 「募集中」は本編にも付いている。企画名に続く実際の題名・回数で判定する。
  if (/^課外授業\d*$/.test(bracketName)) {
    const personalYear = normalizedContent.match(
      /^(?:「募集中」\s*)?私の2026\s*(.*)$/,
    );
    if (
      personalYear &&
      (/^(?:[〜~]|2026年に流行ったもの)/.test(personalYear[1]) ||
        SERIES_PART.test(personalYear[1]))
    ) {
      return "私の2026";
    }
  }

  // この企画は助詞・副題・回数表記が回ごとに異なる。連番のある本編だけをまとめる。
  if (
    /^歴史の主役(?:から|に)学ぶ!?(?:仕事と人生の突破術!?)?(?:第[\d一二三四五六七八九十百]+回|\d+)[〜～~]/.test(
      content.normalize("NFKC").replace(/\s+/g, ""),
    )
  ) {
    return "歴史の主役から学ぶ";
  }

  // パターン1: 「シリーズ名N〜」（末尾の数字+〜）
  const numTildeMatch = content.match(
    /^(.+?)(\d+|[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳])[〜～]/,
  );
  if (numTildeMatch && numTildeMatch[1].trim().length >= 4) {
    return normalizeSeriesName(numTildeMatch[1]);
  }

  // パターン2: 「シリーズ名 最終回」「シリーズ名 完結」
  const finalMatch = content.match(/^(.+?)[\s\u3000]*(最終回|完結)/);
  if (finalMatch && finalMatch[1].trim().length >= 4) {
    return normalizeSeriesName(finalMatch[1]);
  }

  return null;
}
