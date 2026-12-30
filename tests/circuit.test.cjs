const test = require('node:test');
const assert = require('node:assert/strict');
const { Circuit } = require('../circuit.js');
const templates = require('../templates.js');

function gate(id, type, outputValue = 0) {
    return { id, type, x: 100 * id, y: 20, outputValue };
}
function connect(fromGateId, toGateId, toPin = 0) {
    return { fromGateId, toGateId, fromPin: 0, toPin };
}
function binary(type) {
    return {
        gates: [gate(1, 'INPUT', 1), gate(2, 'INPUT'), gate(3, type), gate(4, 'OUTPUT')],
        connections: [connect(1,3), connect(2,3,1), connect(3,4)],
    };
}

for (const [type, expected] of [['AND','0001'],['OR','0111']]) {
    test(type + ' の真理値表は現在の入力に影響しない', () => {
        const circuit = new Circuit(binary(type));
        const before = circuit.evaluate().values.get(4);
        assert.equal(circuit.truthTable().map(row => row.outputs[0]).join(''), expected);
        assert.equal(circuit.evaluate().values.get(4), before);
        assert.deepEqual(circuit.inputs.map(g => g.outputValue), [1,0]);
    });
}
test('NOTを12段通っても全段と出力が確定する', () => {
    const gates = [gate(1,'INPUT',1), ...Array.from({length:12}, (_,i) => gate(i+2,'NOT')), gate(14,'OUTPUT')];
    const c = new Circuit({gates, connections:gates.slice(1).map(g => connect(g.id-1,g.id))});
    assert.deepEqual(c.truthTable().map(row => row.outputs[0]), [0,1]);
    const {values, steps} = c.evaluate();
    assert.equal(values.get(14),1);
    assert.equal(steps.length,14);
});
test('未配線の入力を0として扱わない', () => {
    const data = binary('AND');
    data.connections.splice(1,1);
    const circuit = new Circuit(data);
    assert.equal(circuit.evaluate().values.get(4), null);
    assert.deepEqual(circuit.truthTable(),[]);
});
test('不正なID、同一ピンの重複配線、未定義の部品とピンを拒否する', () => {
    for (const extra of [connect(1,3),connect(4,3),connect(3,3),connect(3,999),connect(2,3,2)]) {
        const data = binary('OR');
        data.connections.push(extra);
        assert.throws(() => new Circuit(data));
    }
    for (const extra of [gate(1,'INPUT'),gate(8,'BAD'),gate(8,'INPUT',2),{...gate(9,'OR'),x:NaN}]) {
        assert.throws(() => new Circuit({gates:[gate(1,'INPUT'),extra],connections:[]}));
    }
});
test('SRラッチは入力だけの真理値表を出さず、解除後も確定した出力を記憶する', () => {
    const latch = new Circuit(templates.sr_latch);
    assert.equal(latch.feedback,true);
    assert.deepEqual(latch.truthTable(),[]);
    const set = latch.evaluate([0,1]);
    assert.deepEqual(latch.outputs.map(g => set.values.get(g.id)),[1,0]);
    const hold = latch.evaluate([0,0],set.values);
    assert.deepEqual(latch.outputs.map(g => hold.values.get(g.id)),[1,0]);
});
test('帰還回路の保存データで保持状態を復元し、不正な信号値は拒否する', () => {
    const latch = new Circuit(templates.sr_latch);
    const hold = latch.evaluate([0,0],latch.evaluate([0,1]).values);
    const data = JSON.parse(JSON.stringify(latch.snapshot(hold)));
    const loaded = new Circuit(data);
    const { values } = loaded.evaluate();
    assert.deepEqual(loaded.outputs.map(g => values.get(g.id)),[1,0]);
    for (const memory of [true, [], data.memory.map(() => 2)]) {
        assert.throws(() => new Circuit({...data, memory}));
    }
});
test('すべてのテンプレートに不正な配線や部品の重なりがない', () => {
    for (const template of Object.values(templates)) {
        const c = new Circuit(template);
        assert.equal(c.complete,true,template.name);
        for (const a of c.gates) {
            for (const b of c.gates) {
                if (a.id !== b.id) assert.ok(Math.abs(a.x-b.x)>=80 || Math.abs(a.y-b.y)>=60,template.name);
            }
        }
    }
});
for (const [name, expected] of Object.entries({
    half_adder:['00','10','10','01'],
    full_adder:['00','10','10','01','10','01','01','11'],
    mux2to1:['0','0','0','1','1','0','1','1'],
    decoder2to4:['1000','0100','0010','0001'],
    circuit_pattern_a:['0','0','1','0'],
    circuit_pattern_b:['0','0','0','1'],
    circuit_pattern_c:['1','1','1','0'],
    circuit_pattern_d:['0','0','0','1'],
    circuit_pattern_e:['1','0','1','1'],
})) {
    test(name + ' の全入力パターン', () => {
        const rows = new Circuit(templates[name]).truthTable();
        assert.deepEqual(rows.map(row => row.outputs.join('')),expected);
    });
}

test('最初のNOT回路では0を1に、1を0に変える', () => {
    const example = new Circuit(templates.first_not);
    assert.equal(example.complete, true);
    assert.deepEqual(example.truthTable(), [
        {inputs: [0], outputs: [1]},
        {inputs: [1], outputs: [0]}
    ]);
});

test('帰還が安定しないとき、直前の0を出力せず再読込でも警告を維持する', () => {
    // 入力1の間は OR=1, NOT=0。入力0で OR と NOT が互いの値を変え続ける。
    const data = {
        gates: [gate(1,'INPUT',1), gate(2,'OR'), gate(3,'NOT'), gate(4,'OUTPUT')],
        connections: [connect(1,2), connect(3,2,1), connect(2,3), connect(3,4)]
    };
    const ready = new Circuit(data).evaluate();
    assert.equal(ready.values.get(4), 0);
    data.gates[0].outputValue = 0;
    const loop = new Circuit(data);
    const result = loop.evaluate(undefined, ready.values);
    assert.equal(result.stable, false);
    assert.equal(result.values.get(4), null);
    const restored = new Circuit(JSON.parse(JSON.stringify(loop.snapshot(result))));
    assert.equal(restored.evaluate().stable, false);
    assert.equal(restored.evaluate().values.get(4), null);
    assert.equal(restored.evaluate([1]).values.get(4), 0);
    assert.deepEqual(restored.truthTable(), []);
});

test('未配線のAND・ORは片方の入力だけで完成した出力に見せない', () => {
    for (const [type, value] of [['AND',0],['OR',1]]) {
        const data = binary(type);
        data.gates[0].outputValue = value;
        data.connections.splice(1,1);
        const circuit = new Circuit(data);
        assert.equal(circuit.evaluate().values.get(3), null);
        assert.equal(circuit.evaluate().values.get(4), null);
        assert.deepEqual(circuit.truthTable(), []);
    }
});

test('1～4入力を分岐し、全部品の値・真理値表・保存後の結果が順序によらず一致する', () => {
    for (let n = 1; n <= 4; n++) {
        // 各入力をそのまま出力し、もう一枝をNOTに通す。入力順と出力順だけを固定する。
        const sources = Array.from({length:n}, (_,i) => gate(i+1,'INPUT'));
        const inverters = sources.map(g => gate(g.id+10,'NOT'));
        const outputs = sources.flatMap(g => [gate(g.id+20,'OUTPUT'),gate(g.id+30,'OUTPUT')]);
        const wires = sources.flatMap(g => [connect(g.id,g.id+20),connect(g.id,g.id+10),connect(g.id+10,g.id+30)]);
        for (const reversed of [false,true]) {
            const circuit = new Circuit({
                gates:reversed ? [...outputs,...inverters,...sources] : [...sources,...inverters,...outputs],
                connections:reversed ? [...wires].reverse() : wires
            });
            const table = circuit.truthTable();
            assert.equal(table.length,2**n);
            const restored = new Circuit(JSON.parse(JSON.stringify(circuit.snapshot(circuit.evaluate()))));
            assert.deepEqual(restored.truthTable(),table);
            for (let i = 0; i < 2**n; i++) {
                const bits = Array.from(i.toString(2).padStart(n,'0'), Number);
                const expected = bits.flatMap(bit => bit ? [1,0] : [0,1]);
                assert.deepEqual(table[i], { inputs:bits, outputs:expected });
                const {steps, values} = restored.evaluate(bits);
                assert.deepEqual(outputs.map(g => values.get(g.id)), expected);
                assert.deepEqual(inverters.map(g => steps[1].values.get(g.id)), bits.map(v => 1-v));
                assert.ok(inverters.every(g => steps[0].values.get(g.id) === null));
            }
        }
    }
});

test('5入力のときはシミュレーションを保ち、表の先頭16行だけを見せない', () => {
    const c = new Circuit({
        gates:[1,2,3,4,5].map(id => gate(id,'INPUT')).concat(gate(6,'OUTPUT')),
        connections:[connect(5,6)]
    });
    assert.deepEqual(c.truthTable(),[]);
    assert.equal(c.evaluate([0,0,0,0,1]).values.get(6),1);
});

test('選んだ配線の信号を入力順に求め、最終出力とは別に照合できる', () => {
    const c = new Circuit(templates.circuit_pattern_c);
    const normal = c.truthTable();
    const rows = c.truthTable(3);
    assert.deepEqual(rows.map(row => row.signal), [0, 0, 0, 1]);
    assert.deepEqual(rows.map(row => row.outputs[0]), [1, 1, 1, 0]);
    assert.deepEqual(c.truthTable(), normal);
    assert.equal('signal' in normal[0], false);
    const disconnected = new Circuit({...templates.circuit_pattern_c,
        connections:c.connections.filter(w => w.fromGateId !== 2)});
    assert.deepEqual(disconnected.truthTable(3), []);
});

test('未接続でも予想用の入力順は変えず、出力は計算しない', () => {
    const data = binary('AND');
    const open = new Circuit({...data,connections:data.connections.slice(0,2)});
    assert.deepEqual(open.inputPatterns(),[[0,0],[0,1],[1,0],[1,1]]);
    assert.deepEqual(open.truthTable(),[]);
    assert.deepEqual(new Circuit(data).truthTable().map(row => row.inputs),open.inputPatterns());
    assert.deepEqual(new Circuit(templates.sr_latch).inputPatterns(),[]);
});

test('半加算器の二つの組み方を、整数の和から独立に全行検算する', () => {
    // 片方だけ1の二条件をORで結ぶ。桁上がりは独立したANDで作る。
    const alternative = {
        gates:['INPUT','INPUT','NOT','NOT','AND','AND','OR','AND','OUTPUT','OUTPUT']
            .map((type,i) => gate(i+1,type)),
        connections:[connect(1,3),connect(2,4),connect(1,5),connect(4,5,1),connect(3,6),
            connect(2,6,1),connect(5,7),connect(6,7,1),connect(1,8),connect(2,8,1),connect(7,9),connect(8,10)]
    };
    for (const data of [templates.half_adder,alternative]) {
        const c = new Circuit(data);
        const rows = c.truthTable();
        assert.equal(rows.length,4);
        for (let i=0;i<4;i++) {
            const a = Math.floor(i/2), b = i%2;
            const outputs = [(a+b)%2,Math.floor((a+b)/2)];
            assert.deepEqual(rows[i],{inputs:[a,b],outputs});
            const {values} = c.evaluate([a,b]);
            assert.deepEqual(c.outputs.map(g => values.get(g.id)),outputs);
            if (data === alternative) {
                assert.equal(values.get(5),Number(a>b));
                assert.equal(values.get(6),Number(a<b));
            }
        }
    }
});

test('半加算器の桁上がりはAND1からの枝だけをたどり、和は両入力の分岐をたどる', () => {
    const c = new Circuit(templates.half_adder);
    const carry = c.pathToOutput(8);
    assert.deepEqual([...carry.gates].sort(),[1,2,3,8]);
    assert.deepEqual(c.connections.filter(w=>carry.wires.has(w)).map(w=>[w.fromGateId,w.toGateId]),[[1,3],[2,3],[3,8]]);
    const sum = c.pathToOutput(7);
    assert.equal(sum.wires.size,8);
    assert.equal(sum.gates.has(8),false);
    assert.equal(c.pathToOutput(3),null);
    assert.equal(new Circuit(templates.sr_latch).pathToOutput(7),null);
});
