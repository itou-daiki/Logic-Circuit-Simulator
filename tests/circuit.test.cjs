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
