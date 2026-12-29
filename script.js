'use strict';

const byId = id => document.getElementById(id);
const canvas = byId('canvas');
const board = canvas.parentElement;
const ctx = canvas.getContext('2d');
const empty = () => ({ gates: [], connections: [] });
const storageKey = 'logic-circuit.v1';
const undoStack = [];
const redoStack = [];
const gateWidth = 80;
const gateHeight = 60;
const colors = { AND: '#0f5fa8', OR: '#5143a8', NOT: '#98540b', INPUT: '#096c72', OUTPUT: '#16683b' };
const names = { INPUT: '入力', OUTPUT: '出力', AND: 'AND', OR: 'OR', NOT: 'NOT' };
let circuit = new Circuit(empty());
let result = circuit.evaluate();
let mode = 'drag';
let startPin = null;
let pointer = null;
let drag = null;
let pan = null;
let zoom = 1;
let fitToBoard = true;
let showSignals = true;
let step = null;
let timer = null;
let scale = 1;

function label(gate) {
    if (gate.type === 'INPUT') return '入力' + (circuit.inputs.indexOf(gate) + 1);
    if (gate.type === 'OUTPUT') return '出力' + (circuit.outputs.indexOf(gate) + 1);
    return gate.type;
}

function valueText(value) {
    return value ?? '–';
}

function notice(message, warning = false) {
    byId('modeIndicator').textContent = message;
    byId('modeIndicator').classList.toggle('warning', warning);
}

function setMode(next) {
    mode = next;
    drag = null;
    startPin = null;
    pointer = null;
    for (const button of document.querySelectorAll('[data-gate], [data-mode]')) {
        button.setAttribute('aria-pressed', String((button.dataset.gate || button.dataset.mode) === mode));
    }
    const instructions = {
        drag: '移動　部品をドラッグして移動します。入力を押すと0と1が切り替わります。',
        connect: '接続　右の出力ピン、次に別の部品の左の入力ピンを押します。',
        delete: '削除　消したい配線または部品を押してください。',
    };
    notice(instructions[next] || '配置　' + names[next] + 'を置く場所を押してください。');
    draw();
}

function persist() {
    try {
        if (circuit.gates.length) localStorage.setItem(storageKey, JSON.stringify(circuit.snapshot(result)));
        else localStorage.removeItem(storageKey);
    } catch {
        byId('storageNotice').textContent = '自動保存不可。保存を利用してください。';
    }
}

function pause() {
    clearInterval(timer);
    timer = null;
}

function historyEntry() {
    return circuit.feedback ? new Circuit(circuit.snapshot(result)) : circuit;
}

function commit(next, { remember = true, retainSignals = false } = {}) {
    if (remember) {
        redoStack.length = 0;
        undoStack.push(historyEntry());
        if (undoStack.length > 50) undoStack.shift();
    }
    pause();
    step = null;
    startPin = null;
    drag = null;
    circuit = next;
    result = circuit.evaluate(undefined, retainSignals ? result.values : undefined);
    persist();
    render();
}

function edit(change, retainSignals = false) {
    const data = structuredClone(circuit.toJSON());
    change(data);
    try {
        commit(new Circuit(data), { retainSignals });
        return true;
    } catch (error) {
        notice(error.message, true);
        return false;
    }
}

function toggleInput(id) {
    edit(data => {
        const gate = data.gates.find(item => item.id === id);
        gate.outputValue = 1 - gate.outputValue;
    }, true);
}

// 同じ座標系を描画とポインター判定の両方に使う。
function resize() {
    const width = Math.max(board.clientWidth, ...circuit.gates.map(g => g.x + gateWidth + 18));
    const height = Math.max(board.clientHeight, ...circuit.gates.map(g => g.y + gateHeight + 18));
    if (fitToBoard && board.clientWidth && board.clientHeight) {
        zoom = Math.min(1, board.clientWidth / width, board.clientHeight / height);
    }
    const cssWidth = Math.max(board.clientWidth, Math.round(width * zoom));
    const cssHeight = Math.max(board.clientHeight, Math.round(height * zoom));
    const dpr = Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(cssWidth, cssHeight));
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    canvas.style.width = cssWidth + 'px';
    canvas.style.height = cssHeight + 'px';
    scale = dpr * zoom;
    byId('zoomReset').textContent = Math.round(zoom * 100) + '%';
    byId('zoomIn').disabled = zoom >= 3;
    byId('zoomOut').disabled = zoom <= .3;
    draw();
}

function gatePosition(gate) {
    return drag?.id === gate.id && drag.moved ? drag.position : gate;
}

function pins(gate) {
    const { x, y } = gatePosition(gate);
    const count = inputCount[gate.type];
    const list = Array.from({ length: count }, (_, index) => ({
        x, y: y + gateHeight * (index + 1) / (count + 1), index, output: false, gate
    }));
    if (gate.type !== 'OUTPUT') list.push({ x: x + gateWidth, y: y + gateHeight / 2, index: 0, output: true, gate });
    return list;
}

function wirePath(wire) {
    const from = pins(circuit.byId.get(wire.fromGateId)).at(-1);
    const to = pins(circuit.byId.get(wire.toGateId))[wire.toPin];
    const curve = new Path2D();
    const bend = Math.min(75, Math.abs(to.x - from.x) / 2);
    curve.moveTo(from.x,from.y);
    if (to.x <= from.x) {
        // 戻り線は部品の外まで出し、入力側のピンまで追えるようにする。
        const rise = to.y - from.y;
        const left = Math.max(3, to.x - 21);
        const right = Math.min(canvas.width / scale - 3, from.x + 21);
        const detour = Math.max(from.y, to.y) + 47;
        const level = detour < canvas.height / scale - 10 ? detour : Math.min(from.y, to.y) - 47;
        const a = { x: right, y: Math.abs(rise) < 85 ? level : from.y + Math.sign(rise) * 39 };
        const b = { x: left, y: Math.abs(rise) < 85 ? level : to.y - Math.sign(rise) * 31 };
        curve.lineTo(right, from.y);
        curve.lineTo(a.x, a.y);
        curve.lineTo(b.x, b.y);
        curve.lineTo(left, to.y);
        curve.lineTo(to.x, to.y);
        return { curve, from: a, to: b, bend: 0, reverse: true };
    }
    curve.bezierCurveTo(from.x + bend, from.y, to.x - bend, to.y, to.x, to.y);
    return { curve, from, to, bend };
}

// 曲線上を少しずつずらして、交差する線や部品の上に信号値が重ならないようにする。
function signalPosition({ from, to, bend, reverse }, taken) {
    const candidates = reverse ? [.25, .75, .35, .65] : [.5, .35, .65, .25, .75];
    for (const t of candidates) {
        const u = 1 - t;
        const x = u**3*from.x + 3*u*u*t*(from.x+bend) + 3*u*t*t*(to.x-bend) + t**3*to.x;
        const y = (u**3 + 3*u*u*t)*from.y + (3*u*t*t + t**3)*to.y;
        if (taken.some(point => Math.hypot(point.x - x, point.y - y) < 23)) continue;
        if (circuit.gates.some(g => {
            const p = gatePosition(g);
            return x > p.x - 14 && x < p.x + gateWidth + 14 && y > p.y - 12 && y < p.y + gateHeight + 12;
        })) continue;
        taken.push({x,y});
        return {x,y};
    }
    return null;
}

function disk(x, y, radius, color) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
}

function draw() {
    const styles = getComputedStyle(document.documentElement);
    const color = key => styles.getPropertyValue('--' + key).trim();
    const signal = color('signal');
    const wireColor = color('wire');
    const values = step === null ? result.values : result.steps[step].values;
    ctx.save();
    ctx.setTransform(scale,0,0,scale,0,0);
    const width = canvas.width / scale;
    const height = canvas.height / scale;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = color('grid');
    for (let x = 10; x < width; x += 20) {
        for (let y = 10; y < height; y += 20) ctx.fillRect(x,y,1.4,1.4);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!circuit.gates.length && mode === 'drag') {
        ctx.fillStyle = color('muted');
        ctx.font = '14px sans-serif';
        ctx.fillText('部品を選び、ここに配置します', width/2, height/2);
    }
    const labels = [];
    for (const wire of circuit.connections) {
        const path = wirePath(wire);
        const value = values.get(wire.fromGateId);
        ctx.lineWidth = value === 1 ? 3.5 : 2;
        ctx.strokeStyle = value === 1 ? signal : wireColor;
        ctx.stroke(path.curve);
        const point = showSignals && signalPosition(path, labels);
        if (point) {
            const { x, y } = point;
            disk(x,y,10,value === 1 ? '#106cc6' : '#546276');
            ctx.fillStyle = '#fff';
            ctx.font = 'bold 13px sans-serif';
            ctx.fillText(valueText(value), x,y);
        }
    }
    if (startPin && pointer) {
        ctx.beginPath();
        ctx.setLineDash([5,4]);
        ctx.moveTo(startPin.x,startPin.y);
        ctx.lineTo(pointer.x,pointer.y);
        ctx.strokeStyle = signal;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
    }
    for (const gate of circuit.gates) {
        const { x, y } = gatePosition(gate);
        const highlight = step !== null && result.steps[step].gates.includes(gate);
        if (highlight) {
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#da8400';
            ctx.strokeRect(x-4, y-4, gateWidth+8, gateHeight+8);
        }
        ctx.fillStyle = colors[gate.type];
        ctx.fillRect(x,y,gateWidth,gateHeight);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 14px sans-serif';
        const terminal = gate.type === 'INPUT' || gate.type === 'OUTPUT';
        ctx.fillText(label(gate),x+40,y+(terminal ? 18 : 30));
        if (terminal) {
            ctx.font = 'bold 21px sans-serif';
            ctx.fillText(valueText(values.get(gate.id)),x+40,y+41);
        }
        for (const pin of pins(gate)) {
            const selected = startPin?.gate === gate && pin.output;
            const sourceId = pin.output ? gate.id : circuit.sources.get(gate.id)[pin.index];
            disk(pin.x,pin.y,8,selected ? '#ffc44a' : '#fff');
            disk(pin.x,pin.y,5.5,values.get(sourceId) === 1 ? '#106cc6' : '#596d86');
        }
    }
    ctx.restore();
}

function position(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom };
}

function connect(pin) {
    if (!startPin) {
        if (!pin.output) return notice('接続　先に右の出力ピンを押してください。', true);
        setMode('connect');
        startPin = pin;
        notice('接続　' + label(pin.gate) + 'から、別の部品の左の入力ピンを選んでください。');
    } else {
        const from = startPin;
        startPin = null;
        if (pin.output) notice('出力同士はつなげません。右の出力ピンから選び直してください。', true);
        else if (edit(data => data.connections.push({
            fromGateId: from.gate.id, fromPin: from.index, toGateId: pin.gate.id, toPin: pin.index
        }))) setMode('drag');
    }
    draw();
}

function removeAt(gate, point) {
    if (gate) {
        edit(data => {
            data.gates = data.gates.filter(item => item.id !== gate.id);
            data.connections = data.connections.filter(w => w.fromGateId !== gate.id && w.toGateId !== gate.id);
        });
    } else {
        ctx.save();
        ctx.resetTransform();
        ctx.lineWidth = 22 / zoom;
        const index = circuit.connections.findLastIndex(wire => {
            const { curve } = wirePath(wire);
            return ctx.isPointInStroke(curve,point.x,point.y);
        });
        ctx.restore();
        if (index >= 0) edit(data => data.connections.splice(index,1));
        else notice('削除　消したい部品か配線の上を押してください。', true);
    }
}

function bounded(x,y) {
    return {
        x: Math.min(4000, Math.max(9, Math.min(canvas.width/scale-gateWidth-9, Math.round(x)))),
        y: Math.min(4000, Math.max(9, Math.min(canvas.height/scale-gateHeight-9, Math.round(y))))
    };
}

function overlaps(point, exceptId) {
    return circuit.gates.some(g => g.id !== exceptId &&
        Math.abs(point.x-g.x) < gateWidth && Math.abs(point.y-g.y) < gateHeight);
}

canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const point = position(event);
    const gates = [...circuit.gates].reverse();
    const gate = gates.find(g => point.x >= g.x && point.x <= g.x+gateWidth && point.y >= g.y && point.y <= g.y+gateHeight);
    if (mode === 'delete') return removeAt(gate, point);
    const pin = gates.flatMap(pins).find(p => Math.hypot(p.x-point.x,p.y-point.y) <= Math.min(15, 10/zoom));
    if (pin) return connect(pin);
    if (mode === 'connect') {
        setMode('drag');
        return;
    }
    if (mode !== 'drag') {
        const spot = bounded(point.x-40,point.y-30);
        if (overlaps(spot)) return notice('配置　部品が重ならない場所を選んでください。', true);
        if (edit(data => data.gates.push({
            id: Math.max(0,...data.gates.map(g => g.id))+1, type: mode, ...spot, outputValue: 0
        }))) setMode(mode);
        return;
    }
    if (!gate && (board.scrollWidth > board.clientWidth || board.scrollHeight > board.clientHeight)) {
        canvas.setPointerCapture(event.pointerId);
        pan = { x: event.clientX + board.scrollLeft, y: event.clientY + board.scrollTop, id: event.pointerId };
    }
    if (gate) {
        canvas.setPointerCapture(event.pointerId);
        drag = { id: gate.id, pointerId: event.pointerId, origin: point, moved: false };
    }
});

canvas.addEventListener('pointermove', event => {
    if (!event.isPrimary) return;
    if (pan?.id === event.pointerId) {
        board.scrollTo(pan.x - event.clientX, pan.y - event.clientY);
        return;
    }
    pointer = position(event);
    if (drag && event.pointerId === drag.pointerId) {
        const gate = circuit.byId.get(drag.id);
        const dx = pointer.x - drag.origin.x;
        const dy = pointer.y - drag.origin.y;
        if (Math.hypot(dx,dy) * zoom > 4) drag.moved = true;
        drag.position = bounded(gate.x + dx, gate.y + dy);
        draw();
    } else if (startPin) draw();
});

canvas.addEventListener('pointerup', event => {
    if (pan?.id === event.pointerId) pan = null;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const {id, moved, position: spot} = drag;
    drag = null;
    const gate = circuit.byId.get(id);
    if (moved && !overlaps(spot,id)) {
        edit(data => Object.assign(data.gates.find(item => item.id === id), spot), true);
    } else if (!moved && gate.type === 'INPUT') toggleInput(id);
    else draw();
});
canvas.addEventListener('pointercancel', () => { pan = null; drag = null; draw(); });

function updateTable() {
    const inputs = byId('inputControls');
    inputs.replaceChildren();
    for (const gate of circuit.inputs) {
        const button = document.createElement('button');
        button.textContent = label(gate) + '　' + gate.outputValue;
        button.setAttribute('aria-pressed', String(Boolean(gate.outputValue)));
        button.onclick = () => {
            toggleInput(gate.id);
            byId('inputControls').children[circuit.inputs.findIndex(item => item.id === gate.id)]?.focus({preventScroll:true});
        };
        inputs.append(button);
    }
    const area = byId('truthTableContent');
    area.replaceChildren();
    const rows = circuit.truthTable();
    const summary = byId('signalSummary');
    summary.hidden = !rows.length;
    summary.replaceChildren();
    if (!rows.length) {
        const info = document.createElement('p');
        info.className = 'empty-state';
        if (!circuit.gates.length) info.textContent = '入力と出力をつなぐと、ここに真理値表が表示されます。テンプレートからも始められます。';
        else if (!circuit.complete) info.textContent = '入力と出力を置き、各部品の左のピンをすべてつないでください。';
        else if (!result.stable) info.textContent = '信号が安定しません。帰還する配線を確認してください。';
        else if (circuit.feedback) info.textContent = '帰還回路は前の状態にも依存するため、入力だけの真理値表は表示しません。';
        else info.textContent = '真理値表は入力が4個以下のときに表示します。';
        area.append(info);
        if (circuit.complete) {
            const values = document.createElement('p');
            values.textContent = circuit.outputs.map(g => label(g) + '　' + valueText(result.values.get(g.id))).join('　');
            area.append(values);
        }
        return;
    }
    const table = document.createElement('table');
    table.setAttribute('aria-label','現在の回路の真理値表');
    const header = table.createTHead().insertRow();
    for (const gate of [...circuit.inputs,...circuit.outputs]) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = label(gate);
        header.append(th);
    }
    const body = table.createTBody();
    for (const row of rows) {
        const tr = body.insertRow();
        if (row.inputs.every((v,i) => v === circuit.inputs[i].outputValue)) {
            tr.setAttribute('aria-current','true');
            for (const [title, values] of [['現在の入力', row.inputs], ['最終出力', row.outputs]]) {
                const group = document.createElement('span');
                const bits = document.createElement('b');
                bits.textContent = values.map(valueText).join(', ');
                group.append(title, bits);
                summary.append(group);
            }
        }
        for (const input of row.inputs) tr.insertCell().textContent = input;
        row.outputs.forEach((output,i) => {
            const cell = tr.insertCell();
            cell.className = i ? 'output' : 'output first';
            cell.textContent = valueText(output);
        });
    }
    const save = document.createElement('button');
    save.type = 'button';
    save.textContent = '真理値表をCSVで保存';
    save.onclick = () => {
        const header = [...circuit.inputs, ...circuit.outputs].map(label);
        const cells = [header,...rows.map(r=>[...r.inputs,...r.outputs].map(valueText))];
        const csv = cells.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
        link.download = '真理値表.csv';
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),3000);
    };
    area.append(table,save);
}

function displayStep() {
    const active = step !== null;
    byId('simulationDetails').hidden = !active;
    byId('simulate').textContent = active ? '最初から確認' : 'シミュレート開始';
    if (active) {
        const last = result.steps.length - 1;
        if (step === last) pause();
        byId('stepBackward').disabled = step === 0;
        byId('stepForward').disabled = step === last;
        byId('autoStep').disabled = timer !== null || step === last;
        byId('pauseAuto').disabled = timer === null;
        byId('currentStepInfo').textContent = step + ' / ' + last;
        const { values, gates } = result.steps[step];
        const details = byId('simulationSteps');
        const title = document.createElement('b');
        title.textContent = step === 0 ? '入力の確認' : step === last ? '出力の確認' : '信号の伝わり方';
        details.replaceChildren(title);
        for (const gate of gates) {
            const pins = circuit.sources.get(gate.id);
            const operands = pins.map(id => valueText(result.steps[Math.max(0,step-1)].values.get(id)));
            const operation = operands.length ? '（' + operands.join('、') + '）' : '';
            const line = document.createElement('div');
            line.textContent = label(gate) + operation + ' → ' + valueText(values.get(gate.id));
            details.append(line);
        }
    }
    draw();
}

function render() {
    byId('firstStep').hidden = circuit.gates.length > 0;
    byId('wireStep').hidden = circuit.gates.length === 0;
    byId('gateCount').textContent = circuit.gates.length;
    byId('connectionCount').textContent = circuit.connections.length;
    byId('undo').disabled = undoStack.length === 0;
    byId('redo').disabled = redoStack.length === 0;
    byId('clearAll').disabled = circuit.gates.length === 0;
    byId('simulate').disabled = !circuit.complete || !result.stable;
    updateTable();
    resize();
    displayStep();
}

for (const button of document.querySelectorAll('[data-mode], [data-gate]')) {
    button.onclick = () => setMode(button.dataset.mode || button.dataset.gate);
}
byId('simulate').onclick = () => { pause(); step = 0; displayStep(); };
byId('stepForward').onclick = () => { pause(); step++; displayStep(); };
byId('stepBackward').onclick = () => { pause(); step--; displayStep(); };
byId('resetSim').onclick = () => { pause(); step = null; displayStep(); };
byId('autoStep').onclick = () => {
    pause();
    timer = setInterval(() => { step++; displayStep(); }, 850);
    displayStep();
};
byId('pauseAuto').onclick = () => { pause(); displayStep(); };
byId('toggleSignalDisplay').onclick = event => {
    showSignals = !showSignals;
    event.currentTarget.textContent = showSignals ? '信号値を隠す' : '信号値を表示';
    event.currentTarget.setAttribute('aria-pressed',String(showSignals));
    draw();
};

function replaceCircuit(next) {
    fitToBoard = true;
    setMode('drag');
    commit(next);
    board.scrollTo(0,0);
}
byId('clearAll').onclick = () => {
    if (confirm('部品と配線をすべて削除しますか？')) replaceCircuit(new Circuit(empty()));
};
function restoreHistory(source, destination) {
    if (!source.length) return;
    destination.push(historyEntry());
    setMode('drag');
    commit(source.pop(), {remember:false});
}
byId('undo').onclick = () => restoreHistory(undoStack, redoStack);
byId('redo').onclick = () => restoreHistory(redoStack, undoStack);
byId('templateSelect').onchange = event => { byId('loadTemplate').disabled = !event.target.value; };
byId('tryNot').onclick = () => {
    byId('templateSelect').value = 'first_not';
    byId('loadTemplate').disabled = false;
    byId('loadTemplate').click();
};
byId('loadTemplate').onclick = () => {
    const template = circuitTemplates[byId('templateSelect').value];
    if (!template || (circuit.gates.length && !confirm('現在の回路を「' + template.name + '」に置き換えますか？'))) return;
    replaceCircuit(new Circuit(template));
    notice(template.name + '　' + template.description);
};
byId('saveCircuit').onclick = () => {
    const blob = new Blob([JSON.stringify(circuit.snapshot(result), null, 2)], { type:'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'logic_circuit.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),1000);
};
byId('loadCircuit').onclick = () => {
    const filePicker = document.createElement('input');
    filePicker.type = 'file';
    filePicker.accept = '.json';
    filePicker.onchange = async () => {
        const file = filePicker.files[0];
        if (!file) return;
        try {
            if (file.size > 1024 * 1024) throw new Error();
            const next = new Circuit(JSON.parse(await file.text()));
            if (!circuit.gates.length || confirm('現在の回路をファイルの内容に置き換えますか？')) replaceCircuit(next);
        } catch {
            notice('ファイルを読み込めません。回路データの形式と配線を確認してください。',true);
        }
    };
    filePicker.click();
};

byId('zoomFit').onclick = () => { fitToBoard = true; resize(); board.scrollTo(0,0); };
byId('zoomIn').onclick = () => { fitToBoard = false; zoom = Math.min(3, zoom + .1); resize(); };
byId('zoomOut').onclick = () => { fitToBoard = false; zoom = Math.max(.3, zoom - .1); resize(); };
byId('zoomReset').onclick = () => { fitToBoard = false; zoom = 1; resize(); board.scrollTo(0,0); };
byId('closeQuickStart').onclick = () => {
    byId('quickStartGuide').hidden = true;
    try { localStorage.setItem('hideQuickStart','true'); } catch { /* セッション内のみ */ }
};
byId('showHelp').onclick = () => byId('helpModal').showModal();
byId('closeHelp').onclick = () => byId('helpModal').close();
byId('toggleEducationPanel').onclick = event => {
    const panel = byId('educationContent');
    panel.hidden = !panel.hidden;
    event.currentTarget.setAttribute('aria-expanded',String(!panel.hidden));
    if (!panel.hidden) panel.scrollIntoView({block:'nearest'});
};

document.addEventListener('keydown', event => {
    if (event.isComposing || byId('helpModal').open || event.target.closest('input,select,textarea')) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
        const action = {z:event.shiftKey ? 'redo' : 'undo', y:event.ctrlKey ? 'redo' : null, s:'saveCircuit',o:'loadCircuit'}[key];
        if (action) {
            event.preventDefault();
            byId(action).click();
        }
    } else if (!event.altKey) {
        if (key === 'escape' || key === 'd') setMode('drag');
        if (key === 'c') setMode('connect');
        if (key === 'delete' || key === 'backspace') setMode('delete');
        if (key === '?') byId('showHelp').click();
    }
});

setMode('drag');
try {
    byId('quickStartGuide').hidden = localStorage.getItem('hideQuickStart') === 'true';
    const saved = localStorage.getItem(storageKey);
    if (saved) {
        circuit = new Circuit(JSON.parse(saved));
        result = circuit.evaluate();
    }
} catch {
    byId('storageNotice').textContent = '自動保存データを読み込めません。';
}
new ResizeObserver(resize).observe(board);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change',draw);
render();
