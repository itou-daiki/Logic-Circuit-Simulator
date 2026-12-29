const circuitTemplates = {
    first_not: {
        name: "NOT回路",
        description: "左の入力を押して、0と1を切り替えてみましょう。下の真理値表では、今の入力と出力の組が強調されます。",
        gates: [
            {id: 1, type: "INPUT", x: 20, y: 100, outputValue: 0},
            {id: 2, type: "NOT", x: 145, y: 100, outputValue: 0},
            {id: 3, type: "OUTPUT", x: 270, y: 100, outputValue: 0}
        ],
        connections: [
            {fromGateId: 1, fromPin: 0, toGateId: 2, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 3, toPin: 0}
        ]
    },
    double_not: {
        name: "NOT回路を2個",
        description: "入力を変えると、NOT1とNOT2の出力はそれぞれどうなりますか？",
        gates: [
            {id: 1, type: "INPUT", x: 18, y: 100},
            {id: 2, type: "NOT", x: 142, y: 100},
            {id: 3, type: "NOT", x: 266, y: 100},
            {id: 4, type: "OUTPUT", x: 390, y: 100}
        ],
        connections: [
            {fromGateId: 1, fromPin: 0, toGateId: 2, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 3, toPin: 0},
            {fromGateId: 3, fromPin: 0, toGateId: 4, toPin: 0}
        ]
    },
    half_adder: {
        name: "半加算器",
        description: "出力1は和（A⊕B）、出力2は桁上がり（A∧B）です。",
        gates: [
            {id: 1, type: "INPUT", x: 50, y: 115, outputValue: 0},
            {id: 2, type: "INPUT", x: 50, y: 265, outputValue: 0},
            {id: 3, type: "AND", x: 250, y: 85, outputValue: 0},
            {id: 4, type: "OR", x: 250, y: 235, outputValue: 0},
            {id: 5, type: "NOT", x: 400, y: 145, outputValue: 0},
            {id: 6, type: "AND", x: 550, y: 175, outputValue: 0},
            {id: 7, type: "OUTPUT", x: 700, y: 175, outputValue: 0}, // Sum出力
            {id: 8, type: "OUTPUT", x: 700, y: 85, outputValue: 0}   // Carry出力
        ],
        connections: [
            // Carry回路: A AND B
            {fromGateId: 1, fromPin: 0, toGateId: 3, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 3, toPin: 1},
            {fromGateId: 3, fromPin: 0, toGateId: 8, toPin: 0},

            // Sum回路: A XOR B = (A OR B) AND NOT(A AND B)
            {fromGateId: 1, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 4, toPin: 1},
            {fromGateId: 3, fromPin: 0, toGateId: 5, toPin: 0},
            {fromGateId: 4, fromPin: 0, toGateId: 6, toPin: 1},
            {fromGateId: 5, fromPin: 0, toGateId: 6, toPin: 0},
            {fromGateId: 6, fromPin: 0, toGateId: 7, toPin: 0}
        ]
    },
    full_adder: {
        name: "全加算器",
        description: "入力1・2と繰り上がり入力を加算します。出力1は和、出力2は桁上がりです。",
        gates: [
            {id: 1, type: "INPUT", x: 50, y: 125, outputValue: 0},   // A
            {id: 2, type: "INPUT", x: 50, y: 245, outputValue: 0},  // B
            {id: 3, type: "INPUT", x: 50, y: 365, outputValue: 0},  // Cin

            // 第1段半加算器（A⊕B）
            {id: 4, type: "OR", x: 180, y: 85, outputValue: 0},
            {id: 5, type: "AND", x: 180, y: 165, outputValue: 0},
            {id: 6, type: "NOT", x: 280, y: 125, outputValue: 0},
            {id: 7, type: "AND", x: 380, y: 125, outputValue: 0},    // A⊕B

            // 第2段半加算器（(A⊕B)⊕Cin）
            {id: 8, type: "OR", x: 480, y: 205, outputValue: 0},
            {id: 9, type: "AND", x: 480, y: 285, outputValue: 0},
            {id: 10, type: "NOT", x: 580, y: 245, outputValue: 0},
            {id: 11, type: "AND", x: 680, y: 245, outputValue: 0},  // Sum

            // キャリー計算
            {id: 12, type: "OR", x: 580, y: 365, outputValue: 0},   // Cout

            {id: 13, type: "OUTPUT", x: 780, y: 245, outputValue: 0}, // Sum出力
            {id: 14, type: "OUTPUT", x: 780, y: 365, outputValue: 0}  // Cout出力
        ],
        connections: [
            // 第1段半加算器: A⊕B
            {fromGateId: 1, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 4, toPin: 1},
            {fromGateId: 1, fromPin: 0, toGateId: 5, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 5, toPin: 1},
            {fromGateId: 5, fromPin: 0, toGateId: 6, toPin: 0},
            {fromGateId: 4, fromPin: 0, toGateId: 7, toPin: 0},
            {fromGateId: 6, fromPin: 0, toGateId: 7, toPin: 1},

            // 第2段半加算器: (A⊕B)⊕Cin
            {fromGateId: 7, fromPin: 0, toGateId: 8, toPin: 0},
            {fromGateId: 3, fromPin: 0, toGateId: 8, toPin: 1},
            {fromGateId: 7, fromPin: 0, toGateId: 9, toPin: 0},
            {fromGateId: 3, fromPin: 0, toGateId: 9, toPin: 1},
            {fromGateId: 9, fromPin: 0, toGateId: 10, toPin: 0},
            {fromGateId: 8, fromPin: 0, toGateId: 11, toPin: 0},
            {fromGateId: 10, fromPin: 0, toGateId: 11, toPin: 1},

            // キャリー: (A∧B) ∨ (Cin∧(A⊕B))
            {fromGateId: 5, fromPin: 0, toGateId: 12, toPin: 0},
            {fromGateId: 9, fromPin: 0, toGateId: 12, toPin: 1},

            // 出力
            {fromGateId: 11, fromPin: 0, toGateId: 13, toPin: 0},
            {fromGateId: 12, fromPin: 0, toGateId: 14, toPin: 0}
        ]
    },
    mux2to1: {
        name: "2-to-1マルチプレクサ",
        description: "セレクト信号により2つの入力のうち1つを選択",
        gates: [
            {id: 1, type: "INPUT", x: 50, y: 80, outputValue: 0},
            {id: 2, type: "INPUT", x: 50, y: 160, outputValue: 0},
            {id: 3, type: "INPUT", x: 50, y: 240, outputValue: 0},
            {id: 4, type: "NOT", x: 200, y: 240, outputValue: 0},
            {id: 5, type: "AND", x: 350, y: 100, outputValue: 0},
            {id: 6, type: "AND", x: 350, y: 200, outputValue: 0},
            {id: 7, type: "OR", x: 500, y: 150, outputValue: 0},
            {id: 8, type: "OUTPUT", x: 650, y: 150, outputValue: 0}
        ],
        connections: [
            {fromGateId: 3, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 1, fromPin: 0, toGateId: 5, toPin: 0},
            {fromGateId: 4, fromPin: 0, toGateId: 5, toPin: 1},
            {fromGateId: 2, fromPin: 0, toGateId: 6, toPin: 0},
            {fromGateId: 3, fromPin: 0, toGateId: 6, toPin: 1},
            {fromGateId: 5, fromPin: 0, toGateId: 7, toPin: 0},
            {fromGateId: 6, fromPin: 0, toGateId: 7, toPin: 1},
            {fromGateId: 7, fromPin: 0, toGateId: 8, toPin: 0}
        ]
    },
    decoder2to4: {
        name: "2-to-4デコーダ",
        description: "2ビット入力を4つの出力線にデコード",
        gates: [
            {id: 1, type: "INPUT", x: 50, y: 105, outputValue: 0},
            {id: 2, type: "INPUT", x: 50, y: 245, outputValue: 0},
            {id: 3, type: "NOT", x: 150, y: 105, outputValue: 0},
            {id: 4, type: "NOT", x: 150, y: 245, outputValue: 0},
            {id: 5, type: "AND", x: 300, y: 77, outputValue: 0},
            {id: 6, type: "AND", x: 300, y: 161, outputValue: 0},
            {id: 7, type: "AND", x: 300, y: 245, outputValue: 0},
            {id: 8, type: "AND", x: 300, y: 329, outputValue: 0},
            {id: 9, type: "OUTPUT", x: 450, y: 77, outputValue: 0},
            {id: 10, type: "OUTPUT", x: 450, y: 161, outputValue: 0},
            {id: 11, type: "OUTPUT", x: 450, y: 245, outputValue: 0},
            {id: 12, type: "OUTPUT", x: 450, y: 329, outputValue: 0}
        ],
        connections: [
            {fromGateId: 1, fromPin: 0, toGateId: 3, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 3, fromPin: 0, toGateId: 5, toPin: 0},
            {fromGateId: 4, fromPin: 0, toGateId: 5, toPin: 1},
            {fromGateId: 3, fromPin: 0, toGateId: 6, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 6, toPin: 1},
            {fromGateId: 1, fromPin: 0, toGateId: 7, toPin: 0},
            {fromGateId: 4, fromPin: 0, toGateId: 7, toPin: 1},
            {fromGateId: 1, fromPin: 0, toGateId: 8, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 8, toPin: 1},
            {fromGateId: 5, fromPin: 0, toGateId: 9, toPin: 0},
            {fromGateId: 6, fromPin: 0, toGateId: 10, toPin: 0},
            {fromGateId: 7, fromPin: 0, toGateId: 11, toPin: 0},
            {fromGateId: 8, fromPin: 0, toGateId: 12, toPin: 0}
        ]
    },
    sr_latch: {
        name: "SRラッチ",
        description: "入力1はリセット、入力2はセットです。両方を1にするのは禁則です。",
        gates: [
            {id: 1, type: "INPUT", x: 50, y: 145, outputValue: 0},
            {id: 2, type: "INPUT", x: 50, y: 325, outputValue: 0},
            {id: 3, type: "OR", x: 200, y: 181, outputValue: 0},
            {id: 4, type: "OR", x: 200, y: 289, outputValue: 0},
            {id: 5, type: "NOT", x: 350, y: 181, outputValue: 0},
            {id: 6, type: "NOT", x: 350, y: 289, outputValue: 0},
            {id: 7, type: "OUTPUT", x: 500, y: 181, outputValue: 0},
            {id: 8, type: "OUTPUT", x: 500, y: 289, outputValue: 0}
        ],
        connections: [
            {fromGateId: 1, fromPin: 0, toGateId: 3, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 4, toPin: 1},
            {fromGateId: 3, fromPin: 0, toGateId: 5, toPin: 0},
            {fromGateId: 4, fromPin: 0, toGateId: 6, toPin: 0},
            {fromGateId: 6, fromPin: 0, toGateId: 3, toPin: 1},
            {fromGateId: 5, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 5, fromPin: 0, toGateId: 7, toPin: 0},
            {fromGateId: 6, fromPin: 0, toGateId: 8, toPin: 0}
        ]
    },

    // 組み合わせ回路
    circuit_pattern_a: {
        name: "論理回路パターンA",
        description: "OR-AND-NOT の複合回路パターン",
        gates: [
            {id: 1, type: "INPUT", x: 50, y: 80, outputValue: 0},   // A
            {id: 2, type: "INPUT", x: 50, y: 160, outputValue: 0},  // B
            {id: 3, type: "OR", x: 180, y: 120, outputValue: 0},
            {id: 4, type: "AND", x: 320, y: 120, outputValue: 0},
            {id: 5, type: "NOT", x: 180, y: 220, outputValue: 0},
            {id: 6, type: "OUTPUT", x: 480, y: 120, outputValue: 0} // X
        ],
        connections: [
            {fromGateId: 1, fromPin: 0, toGateId: 3, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 3, toPin: 1},
            {fromGateId: 3, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 5, toPin: 0},
            {fromGateId: 5, fromPin: 0, toGateId: 4, toPin: 1},
            {fromGateId: 4, fromPin: 0, toGateId: 6, toPin: 0}
        ]
    },

    circuit_pattern_b: {
        name: "論理回路パターンB",
        description: "AND-OR の基本組み合わせ回路",
        gates: [
            {id: 1, type: "INPUT", x: 50, y: 80, outputValue: 0},   // A
            {id: 2, type: "INPUT", x: 50, y: 160, outputValue: 0},  // B
            {id: 3, type: "AND", x: 180, y: 80, outputValue: 0},
            {id: 4, type: "AND", x: 180, y: 160, outputValue: 0},
            {id: 5, type: "OR", x: 320, y: 120, outputValue: 0},
            {id: 6, type: "OUTPUT", x: 480, y: 120, outputValue: 0} // X
        ],
        connections: [
            {fromGateId: 1, fromPin: 0, toGateId: 3, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 3, toPin: 1},
            {fromGateId: 1, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 4, toPin: 1},
            {fromGateId: 3, fromPin: 0, toGateId: 5, toPin: 0},
            {fromGateId: 4, fromPin: 0, toGateId: 5, toPin: 1},
            {fromGateId: 5, fromPin: 0, toGateId: 6, toPin: 0}
        ]
    },

    circuit_pattern_c: {
        name: "論理回路パターンC",
        description: "AND-NOT の単純な組み合わせ",
        gates: [
            {id: 1, type: "INPUT", x: 50, y: 80, outputValue: 0},   // A
            {id: 2, type: "INPUT", x: 50, y: 160, outputValue: 0},  // B
            {id: 3, type: "AND", x: 180, y: 120, outputValue: 0},
            {id: 4, type: "NOT", x: 320, y: 120, outputValue: 0},
            {id: 5, type: "OUTPUT", x: 480, y: 120, outputValue: 0} // X
        ],
        connections: [
            {fromGateId: 1, fromPin: 0, toGateId: 3, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 3, toPin: 1},
            {fromGateId: 3, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 4, fromPin: 0, toGateId: 5, toPin: 0}
        ]
    },

    circuit_pattern_d: {
        name: "論理回路パターンD",
        description: "NOT-OR-NOT の連続回路",
        gates: [
            {id: 1, type: "INPUT", x: 50, y: 80, outputValue: 0},   // A
            {id: 2, type: "INPUT", x: 50, y: 160, outputValue: 0},  // B
            {id: 3, type: "NOT", x: 180, y: 80, outputValue: 0},
            {id: 4, type: "NOT", x: 180, y: 160, outputValue: 0},
            {id: 5, type: "OR", x: 320, y: 120, outputValue: 0},
            {id: 6, type: "NOT", x: 460, y: 120, outputValue: 0},
            {id: 7, type: "OUTPUT", x: 600, y: 120, outputValue: 0} // X
        ],
        connections: [
            {fromGateId: 1, fromPin: 0, toGateId: 3, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 3, fromPin: 0, toGateId: 5, toPin: 0},
            {fromGateId: 4, fromPin: 0, toGateId: 5, toPin: 1},
            {fromGateId: 5, fromPin: 0, toGateId: 6, toPin: 0},
            {fromGateId: 6, fromPin: 0, toGateId: 7, toPin: 0}
        ]
    },

    circuit_pattern_e: {
        name: "論理回路パターンE",
        description: "NOTとORを組み合わせた回路",
        gates: [
            {id: 1, type: "INPUT", x: 50, y: 80, outputValue: 0},   // A
            {id: 2, type: "INPUT", x: 50, y: 200, outputValue: 0},  // B
            {id: 3, type: "NOT", x: 180, y: 200, outputValue: 0},
            {id: 4, type: "OR", x: 320, y: 140, outputValue: 0},
            {id: 5, type: "OUTPUT", x: 480, y: 140, outputValue: 0} // X
        ],
        connections: [
            {fromGateId: 1, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 3, toPin: 0},
            {fromGateId: 3, fromPin: 0, toGateId: 4, toPin: 1},
            {fromGateId: 4, fromPin: 0, toGateId: 5, toPin: 0}
        ]
    },

    all_patterns_abcde: {
        name: "全パターン表示 (A-E)",
        description: "5種類の回路を並べて比較",
        gates: [
            // パターンA (左上)
            {id: 1, type: "INPUT", x: 50, y: 65, outputValue: 0},   // A
            {id: 2, type: "INPUT", x: 50, y: 145, outputValue: 0},   // B
            {id: 3, type: "OR", x: 150, y: 105, outputValue: 0},
            {id: 4, type: "AND", x: 250, y: 105, outputValue: 0},
            {id: 5, type: "NOT", x: 150, y: 225, outputValue: 0},
            {id: 6, type: "OUTPUT", x: 350, y: 105, outputValue: 0}, // X

            // パターンB (右上)
            {id: 7, type: "INPUT", x: 450, y: 65, outputValue: 0},  // A
            {id: 8, type: "INPUT", x: 450, y: 145, outputValue: 0},  // B
            {id: 9, type: "AND", x: 550, y: 65, outputValue: 0},
            {id: 10, type: "AND", x: 550, y: 145, outputValue: 0},
            {id: 11, type: "OR", x: 650, y: 105, outputValue: 0},
            {id: 12, type: "OUTPUT", x: 750, y: 105, outputValue: 0}, // X

            // パターンC (左中央)
            {id: 13, type: "INPUT", x: 50, y: 365, outputValue: 0}, // A
            {id: 14, type: "INPUT", x: 50, y: 445, outputValue: 0}, // B
            {id: 15, type: "AND", x: 150, y: 405, outputValue: 0},
            {id: 16, type: "NOT", x: 250, y: 405, outputValue: 0},
            {id: 17, type: "OUTPUT", x: 350, y: 405, outputValue: 0}, // X

            // パターンD (右中央)
            {id: 18, type: "INPUT", x: 450, y: 365, outputValue: 0}, // A
            {id: 19, type: "INPUT", x: 450, y: 445, outputValue: 0}, // B
            {id: 20, type: "NOT", x: 550, y: 365, outputValue: 0},
            {id: 21, type: "NOT", x: 550, y: 445, outputValue: 0},
            {id: 22, type: "OR", x: 650, y: 405, outputValue: 0},
            {id: 23, type: "NOT", x: 750, y: 405, outputValue: 0},
            {id: 24, type: "OUTPUT", x: 850, y: 405, outputValue: 0}, // X

            // パターンE (中央下)
            {id: 25, type: "INPUT", x: 250, y: 665, outputValue: 0}, // A
            {id: 26, type: "INPUT", x: 250, y: 805, outputValue: 0}, // B
            {id: 27, type: "NOT", x: 350, y: 805, outputValue: 0},
            {id: 28, type: "OR", x: 450, y: 735, outputValue: 0},
            {id: 29, type: "OUTPUT", x: 550, y: 735, outputValue: 0} // X
        ],
        connections: [
            // パターンA接続
            {fromGateId: 1, fromPin: 0, toGateId: 3, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 3, toPin: 1},
            {fromGateId: 3, fromPin: 0, toGateId: 4, toPin: 0},
            {fromGateId: 2, fromPin: 0, toGateId: 5, toPin: 0},
            {fromGateId: 5, fromPin: 0, toGateId: 4, toPin: 1},
            {fromGateId: 4, fromPin: 0, toGateId: 6, toPin: 0},

            // パターンB接続
            {fromGateId: 7, fromPin: 0, toGateId: 9, toPin: 0},
            {fromGateId: 8, fromPin: 0, toGateId: 9, toPin: 1},
            {fromGateId: 7, fromPin: 0, toGateId: 10, toPin: 0},
            {fromGateId: 8, fromPin: 0, toGateId: 10, toPin: 1},
            {fromGateId: 9, fromPin: 0, toGateId: 11, toPin: 0},
            {fromGateId: 10, fromPin: 0, toGateId: 11, toPin: 1},
            {fromGateId: 11, fromPin: 0, toGateId: 12, toPin: 0},

            // パターンC接続
            {fromGateId: 13, fromPin: 0, toGateId: 15, toPin: 0},
            {fromGateId: 14, fromPin: 0, toGateId: 15, toPin: 1},
            {fromGateId: 15, fromPin: 0, toGateId: 16, toPin: 0},
            {fromGateId: 16, fromPin: 0, toGateId: 17, toPin: 0},

            // パターンD接続
            {fromGateId: 18, fromPin: 0, toGateId: 20, toPin: 0},
            {fromGateId: 19, fromPin: 0, toGateId: 21, toPin: 0},
            {fromGateId: 20, fromPin: 0, toGateId: 22, toPin: 0},
            {fromGateId: 21, fromPin: 0, toGateId: 22, toPin: 1},
            {fromGateId: 22, fromPin: 0, toGateId: 23, toPin: 0},
            {fromGateId: 23, fromPin: 0, toGateId: 24, toPin: 0},

            // パターンE接続
            {fromGateId: 25, fromPin: 0, toGateId: 28, toPin: 0},
            {fromGateId: 26, fromPin: 0, toGateId: 27, toPin: 0},
            {fromGateId: 27, fromPin: 0, toGateId: 28, toPin: 1},
            {fromGateId: 28, fromPin: 0, toGateId: 29, toPin: 0}
        ]
    }
};

if (typeof module !== 'undefined') module.exports = circuitTemplates;
