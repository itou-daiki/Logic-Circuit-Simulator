# 論理回路シミュレータの授業用チェック

## 画面で確かめること

- 初めて使う生徒は「NOT回路を試す」で入力を切り替える。出力を予想してから「NOTを2個つなぐ」を押す。「進む」で、入力が1のときにNOT1で0、NOT2で1に反転することを説明し、入力が0の行でも確かめる。
- 自分で組む生徒は、入力を二つ置いてANDの上と下につなぐ。片方を外し、未接続の場所を確かめる。接続元を変え、分岐したもう一方が残ることを確認する。元に戻し、やり直して再読み込みする。
- 投影する教員は、半加算器で入力を両方1にする。AND1の1が出力2（桁上がり）とNOTへ分かれる。NOTの出力が0なので、ORが1でもAND2の出力は0になる。出力1（和）が0、出力2が1の行と照合する。

線が交差しても信号は合流しない。分岐は同じ右ピンから始まる。真理値表の行を選ぶと、すべての入力を一度に変更できる。表には最終出力を示し、図には選んだ段階までに伝わった値を示す。各段階は論理的な順序を表す。実際の素子の遅延時間は扱わない。

## テスト

回路単体のテストは Node.js の組み込み機能だけを使う。画面のテストは Playwright と対応ブラウザを用意し、リポジトリのルートをローカルの静的サーバーで開いて順番に実行する。ポートは空いているものを指定する。

```sh
node --test tests/circuit.test.cjs
export LESSON_URL=http://127.0.0.1:19043/
node --test tests/student-flow.cjs
for BROWSER in chromium webkit; do
    export BROWSER
    node tests/classroom.browser.cjs
    node --test tests/wiring.browser.cjs
done
```

- 単体テストでは既知の真理値表、1〜4入力の分岐と反転、登録順を変えた回路、保存と復元、5入力時の表の非表示を検査する。
- 画面では390pxと1280pxで配置と編集、NOT二段、行の選択、ステップ実行を確認する。390pxでは70%表示の上下ピンの選択と付け替え、1280pxでは交差点の削除防止と帰還の復旧も検査する。
- 帰還の例ではORの一方に入力、もう一方にそのORを反転した信号をつなぐ。入力1で確定させてから0にすると安定しない。前の値を出さず、再読み込みしても同じ状態を検出する。初期値のない帰還で値が未確定の場合と、SRラッチが状態を保持する場合を区別する。

## 設計時に比較した公開資料

2026年12月29日確認。操作と考え方を参考にし、外部のソースコードや画像は取り込んでいない。

| 資料 | 取り入れた点と見送った点 |
| --- | --- |
| [Digital のモデル](https://github.com/hneemann/Digital/blob/master/src/main/java/de/neemann/digital/core/Model.java) と [テスト機能](https://github.com/hneemann/Digital) | 段階的な観察と設計の検算を分ける。入力元と演算理由を各段に示し、期待値はテストに固定した。同じ授業例を再現するため、ランダムな起動順は導入しない。 |
| [Logisim の信号表示](https://cburch.com/logisim/docs/2.7/en/html/guide/bundles/colors.html) と [発振の検出](https://cburch.com/logisim/docs/2.7/en/html/guide/prop/oscillate.html) | 値と異常箇所の両方を示す。投影時にも読めるように数字、線の太さ、破線、枠と部品名を併用した。多ビット線の色分けは対象外。 |
| [Logisim-evolution の信号伝播](https://github.com/logisim-evolution/logisim-evolution/blob/main/src/main/java/com/cburch/logisim/circuit/Propagator.java) | 伝播の反復に上限を持たせる。既存の上限を維持し、打ち切った場合は再読込に必要な初期状態だけを保存する。タイミングの設定画面は増やさない。 |
| [MakersDeck の Digital Logic Simulator](https://makersdeck.com/logic-simulator) | 表の行から回路を試せると、予想と違った入力へ直接戻れる。この教材では行の選択を一度で取り消せる編集として扱う。波形や式の簡単化は今回の操作に不要なので見送った。 |
| [W3C のターゲットサイズ](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) と [ポインター操作の取り消し](https://www.w3.org/WAI/WCAG22/Understanding/pointer-cancellation.html) | 狭いピンの当たり判定だけを広げると隣と重なる。名前で選ぶ操作を併設し、指をずらして離したときには配線や削除を確定しない。 |
