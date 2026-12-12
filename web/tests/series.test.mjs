import assert from "node:assert/strict";
import test from "node:test";
import { extractSeriesName, shouldShowSeries } from "../src/series.ts";

test("年末のヒット企画を第0回から同じシリーズにまとめる", () => {
  for (const title of [
    "【講義1117】2026年ヒット商品から読み解く「仕事と生き方の設計図」第０",
    "【講義1120】2026年ヒット潮流から読み解く！① NISA貧乏と長寿消費",
    "【講義1123】2026年ヒットから読み解く② ブルーカラー転職、Claude",
  ]) {
    assert.equal(extractSeriesName(title), "2026年ヒットから読み解く");
  }
});

test("景気の企画の副題変更と漢数字の回数を統一する", () => {
  for (const title of [
    "【講義1082】「実感なき景気拡大」の正体と私たちが進む道①〜実感なき理由",
    "【講義1108】実感なき景気拡大の正体と、突破する知恵　第二回",
    "【講義1121】『実感なき景気拡大』の正体と、突破する知恵③ コレが国の狙い",
  ]) {
    assert.equal(extractSeriesName(title), "実感なき景気拡大の正体と、突破する知恵");
  }
});

test("新規事業の企画に序章の第0回も含める", () => {
  for (const title of [
    "【講義1113】新規事業の「裏」教科書　第０回",
    "【講義1119】新規事業の「裏」教科書①〜成功法則の罠",
  ]) {
    assert.equal(extractSeriesName(title), "新規事業の「裏」教科書");
  }
});

test("私の学びの丸数字・漢数字・最終回をまとめる", () => {
  for (const title of [
    "【課外授業393】私の学び　第一回〜キヅキと財務会計",
    "【課外授業394】私の学び②〜潜在意識と要約筆記",
    "【課外授業398】私の学び　第六回〜学び方と走り方",
    "【課外授業399】私の学び　最終回〜とにかく何かをはじめよう",
  ]) {
    assert.equal(extractSeriesName(title), "私の学び");
  }
});

test("私の2026の回数がない本編もまとめる", () => {
  for (const title of [
    "【課外授業401】「募集中」私の2026〜2026年に流行ったもの。起こった事。",
    "【課外授業402】「募集中」私の2026〜2026年に流行ったもの。起こった事②",
    "【課外授業403】「募集中」私の2026 第三回〜流行ったもの。起こった事",
    "【課外授業404】「募集中」私の2026 2026年に流行ったもの、起こった事",
  ]) {
    assert.equal(extractSeriesName(title), "私の2026");
  }
});

test("企画名の単なる言及や予告を本編に混ぜない", () => {
  for (const title of [
    "【ホームルーム】2026年ヒットから読み解く企画のお知らせ",
    "【講義】新規事業の「裏」教科書 第2回の予告",
    "【課外授業】私の学び方を紹介します",
    "【ホームルーム】私の2026〜企画のお知らせ",
  ]) {
    assert.equal(extractSeriesName(title), null);
  }
});

test("確認済みの短いシリーズは表示し、通常の5話以上ルールを維持する", () => {
  for (const name of [
    "歴史の主役から学ぶ",
    "私の2026",
    "2026年ヒットから読み解く",
    "実感なき景気拡大の正体と、突破する知恵",
    "新規事業の「裏」教科書",
  ]) {
    assert.equal(shouldShowSeries(name, 2), true);
    assert.equal(shouldShowSeries(name, 0), false);
  }
  assert.equal(shouldShowSeries("通常のシリーズ", 4), false);
  assert.equal(shouldShowSeries("通常のシリーズ", 5), true);
});

test("歴史の主役の助詞・副題・回数表記の違いを一つのシリーズにまとめる", () => {
  for (const title of [
    "【講義1072】歴史の主役から学ぶ！仕事と人生の突破術①〜田中角栄",
    "【講義1087】歴史の主役に学ぶ　第二回〜渋沢栄一「論語と算盤」",
    "【講義1106】歴史の主役から学ぶ　第3回〜松下幸之助",
    "【講義】歴史の主役から学ぶ　第４回～続編",
    "【講義】歴史の主役に学ぶ⑤〜続編",
  ]) {
    assert.equal(extractSeriesName(title), "歴史の主役から学ぶ");
  }
});

test("歴史の主役の告知や単なる言及を本編に混ぜない", () => {
  for (const title of [
    "【限定講義214】新シリーズ始動！歴史の主役に学ぶ！仕事と人生の突破術",
    "【ホームルーム】歴史の主役から学ぶ　第4回の予告",
    "【課外授業】「歴史の主役から学ぶ」の舞台裏",
  ]) {
    assert.equal(extractSeriesName(title), null);
  }
});

test("あんな時代の読点と回数表記を一つのシリーズにまとめる", () => {
  for (const label of [
    "あんな時代もあったね、と",
    "あんな時代もあったねと",
    "あんな時代もあったねと15",
    "あんな時代もあったね、と③",
    "あんな時代もあったねと⑨",
    "あんな時代もあったねと１６",
  ]) {
    assert.equal(
      extractSeriesName(`【${label}】1985年に流行ったもの。起こったこと。`),
      "あんな時代もあったね、と",
    );
  }
});

test("シリーズの告知や舞台裏を本編に混ぜない", () => {
  assert.equal(
    extractSeriesName(
      "【ホームルーム】あの人気企画「あんな時代もあったね、と」が帰ってきます",
    ),
    null,
  );
  assert.equal(
    extractSeriesName(
      "【課外授業195】質問回〜「あんな時代もあったねと」の舞台裏",
    ),
    null,
  );
});

test("既存の連番・最終回・表記揺れの検出を維持する", () => {
  assert.equal(
    extractSeriesName(
      "【講義1096】人生二周目の作り方39〜ゴールテープを切るな！",
    ),
    "人生二周目の作り方",
  );
  assert.equal(
    extractSeriesName(
      "【講義1095】脱・失われた30年　創る未来　最終回〜我々が実行すべき行動指針",
    ),
    "脱・失われた30年　創る未来",
  );
  assert.equal(
    extractSeriesName(
      "【講義1094】今の日本の事は歴史が全て教えてくれる29〜最悪の選択と致命傷",
    ),
    "今の日本のことは歴史が全て教えてくれる",
  );
  assert.equal(extractSeriesName("【講義1100】単発の放送タイトル"), null);
});
