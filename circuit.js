// DOM に依存しない回路の検証と信号伝播。null は未接続または未確定。
const inputCount = { INPUT: 0, OUTPUT: 1, AND: 2, OR: 2, NOT: 1 };

function calculate(type, signals) {
    if (type === 'OR' && signals.includes(1)) return 1;
    if (type === 'AND' && signals.includes(0)) return 0;
    if (signals.includes(null)) return null;
    if (type === 'AND') return 1;
    if (type === 'OR') return 0;
    if (type === 'NOT') return 1 - signals[0];
    return signals[0];
}

class Circuit {
    constructor(data) {
        if (!Array.isArray(data?.gates) || !Array.isArray(data.connections)
            || data.gates.length > 256 || data.connections.length > 512) {
            throw new Error('回路データの形式または大きさが不正です。');
        }
        this.byId = new Map();
        this.sources = new Map();
        this.gates = data.gates.map(({ id, type, x, y, outputValue = 0 }) => {
            if (!Number.isSafeInteger(id) || id <= 0 || id >= Number.MAX_SAFE_INTEGER || this.byId.has(id)
                || typeof type !== 'string' || !Object.hasOwn(inputCount, type)
                || ![x, y].every(n => Number.isFinite(n) && n >= 0 && n <= 4000)
                || ![0, 1].includes(outputValue)) throw new Error('部品の種類・位置・番号・信号を確認してください。');
            const gate = { id, type, x, y, outputValue };
            this.byId.set(id, gate);
            this.sources.set(id, Array(inputCount[type]).fill(null));
            return gate;
        });
        this.connections = data.connections.map(({ fromGateId, fromPin, toGateId, toPin }) => {
            const from = this.byId.get(fromGateId);
            const pins = this.sources.get(toGateId);
            if (!from || from.type === 'OUTPUT' || fromPin !== 0 || !pins || !Number.isInteger(toPin)
                || toPin < 0 || toPin >= pins.length || fromGateId === toGateId) {
                throw new Error('別の部品の出力ピンと入力ピンをつないでください。');
            }
            if (pins[toPin] !== null) throw new Error('この入力ピンは接続済みです。先に配線を削除してください。');
            pins[toPin] = fromGateId;
            return { fromGateId, fromPin, toGateId, toPin };
        });
        this.inputs = this.gates.filter(gate => gate.type === 'INPUT');
        this.outputs = this.gates.filter(gate => gate.type === 'OUTPUT');
        this.complete = this.inputs.length > 0 && this.outputs.length > 0
            && [...this.sources.values()].every(pins => !pins.includes(null));

        // 同じ段の部品は直前の段までの結果を同時に読む。
        this.layers = [];
        const visited = new Set();
        let remaining = this.gates.filter(gate => gate.type !== 'INPUT');
        for (const gate of this.inputs) visited.add(gate.id);
        while (remaining.length) {
            const ready = remaining.filter(gate => this.sources.get(gate.id).every(id => id === null || visited.has(id)));
            if (ready.length === 0) break;
            this.layers.push(ready);
            for (const gate of ready) visited.add(gate.id);
            remaining = remaining.filter(gate => !visited.has(gate.id));
        }
        this.feedback = remaining.length > 0;
        // 残った部品には帰還の先の出力も含まれる。自分自身に戻る部品だけを示す。
        this.loopGates = remaining.filter(gate => {
            const seen = new Set();
            const reachesSelf = id => {
                if (id === gate.id) return true;
                if (id === null || seen.has(id) || visited.has(id)) return false;
                seen.add(id);
                return this.sources.get(id).some(reachesSelf);
            };
            return this.sources.get(gate.id).some(reachesSelf);
        });
        this.memory = new Map();
        if (this.feedback && data.memory !== undefined) {
            if (!Array.isArray(data.memory) || data.memory.length !== this.gates.length
                || data.memory.some(value => ![0, 1, null].includes(value))) {
                throw new Error('帰還回路の信号値を確認してください。');
            }
            this.gates.forEach(({ id }, index) => this.memory.set(id, data.memory[index]));
        }
    }

    evaluate(inputs = this.inputs.map(gate => gate.outputValue), previous = this.memory) {
        let values = new Map(this.gates.map(gate => [gate.id, this.feedback ? previous.get(gate.id) ?? null : null]));
        this.inputs.forEach((gate, i) => values.set(gate.id, inputs[i]));
        const steps = [{ values, gates: this.inputs }];
        const advance = gates => {
            const next = new Map(values);
            for (const { id, type } of gates) {
                const pins = this.sources.get(id).map(source => values.get(source) ?? null);
                // 配線途中では片方が0のANDなども保留。完成したラッチの初期化とは区別する。
                next.set(id, !this.complete && pins.includes(null) ? null : calculate(type, pins));
            }
            return next;
        };
        if (this.feedback) {
            // 帰還回路は直前の状態を使う。収束しない値を結果として表示しない。
            const gates = this.gates.filter(gate => gate.type !== 'INPUT');
            for (let i = 0; i <= this.gates.length * 2; i++) {
                const next = advance(gates);
                const changed = gates.filter(gate => values.get(gate.id) !== next.get(gate.id));
                if (changed.length === 0) return { values, steps, stable: true };
                values = next;
                steps.push({ values, gates: changed });
            }
            // 変化が止まらない部分とその先には、直前の状態を結果として残さない。
            values = new Map(this.gates.map(gate => [gate.id, null]));
            this.inputs.forEach((gate, i) => values.set(gate.id, inputs[i]));
            for (const gates of this.layers) values = advance(gates);
            return { values, steps, stable: false };
        }
        for (const gates of this.layers) {
            values = advance(gates);
            steps.push({ values, gates });
        }
        return { values, steps, stable: true };
    }

    // 同じ出力ピンから分岐していても、指定した出力へ入る枝だけを逆向きにたどる。
    pathToOutput(id) {
        if (!this.complete || this.feedback || this.byId.get(id)?.type !== 'OUTPUT') return null;
        const gates = new Set([id]);
        for (let i=this.layers.length-1; i>=0; i--) {
            for (const gate of this.layers[i]) {
                if (gates.has(gate.id)) for (const source of this.sources.get(gate.id)) gates.add(source);
            }
        }
        const wires = new Set(this.connections.filter(w => gates.has(w.toGateId)));
        return { gates, wires };
    }

    inputPatterns() {
        if (!this.inputs.length || !this.outputs.length || this.feedback || this.inputs.length > 4) return [];
        return Array.from({ length: 2 ** this.inputs.length }, (_, row) =>
            this.inputs.map((_, index) => (row >> (this.inputs.length - 1 - index)) & 1));
    }

    truthTable(signalSource) {
        if (!this.complete) return [];
        return this.inputPatterns().map(inputs => {
            const { values } = this.evaluate(inputs);
            const entry = { inputs, outputs: this.outputs.map(gate => values.get(gate.id)) };
            if (values.has(signalSource)) entry.signal = values.get(signalSource);
            return entry;
        });
    }

    snapshot(result) {
        const data = this.toJSON();
        if (this.feedback) {
            // 安定しなかった場合は同じ初期状態から再評価し、再読込や取り消しでも検出する。
            const memory = result.stable ? result.values : result.steps[0].values;
            data.memory = this.gates.map(gate => memory.get(gate.id));
        }
        return data;
    }

    toJSON() {
        return { gates: this.gates, connections: this.connections };
    }
}

if (typeof module !== 'undefined') module.exports = { Circuit };
