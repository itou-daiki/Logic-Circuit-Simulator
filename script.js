'use strict';

const byId = id => document.getElementById(id);
const canvas = byId('canvas');
const board = canvas.parentElement;
const ctx = canvas.getContext('2d');
const empty = () => ({ gates: [], connections: [] });
const storageKey = 'logic-circuit.v1';
const undoStack = [];
const redoStack = [];
// 同じ回路の入力・移動・配線の履歴では、今観察している線と予想を共有する。
const views = new WeakMap();
function view(model = circuit) {
    if (!views.has(model)) views.set(model, {});
    return views.get(model);
}
function wireIndex(model, wire) {
    if (!wire) return;
    const i = model.connections.findIndex(w => w.fromGateId === wire.fromGateId
        && w.toGateId === wire.toGateId && w.toPin === wire.toPin);
    if (i >= 0) return i;
}
function observedIndex() {
    return wireIndex(circuit, view().wire);
}
let keyboardGate;
let activePath = null;
let reference = null;
const gateWidth = 80;
const gateHeight = 60;
const names = { INPUT: '入力', OUTPUT: '出力', AND: 'AND', OR: 'OR', NOT: 'NOT' };
let circuit = new Circuit(empty());
let result = circuit.evaluate();
let mode = 'drag';
let startPin = null;
let pointer = null;
let drag = null;
let pan = null;
let tap = null;
let zoom = 1;
let fitToBoard = true;
let showSignals = true;
let step = null;
const flow = byId('signalFlow');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const stepDuration = byId('stepDuration');
let tracks = [];
let frame = null;
let progress = null;
let lastFrame;
let scale = 1;

function label(gate) {
    if (gate.type === 'INPUT') return '入力' + (circuit.inputs.indexOf(gate) + 1);
    if (gate.type === 'OUTPUT') return '出力' + (circuit.outputs.indexOf(gate) + 1);
    const same = circuit.gates.filter(item => item.type === gate.type);
    return same.length > 1 ? gate.type + (same.indexOf(gate) + 1) : gate.type;
}

function valueText(value) {
    return value ?? '–';
}

function notice(message, warning = false) {
    byId('modeIndicator').textContent = message;
    byId('modeIndicator').classList.toggle('warning', warning);
}

// 初回の見本と作業中の回路を分離する。見本の操作では保存と履歴を変更しない。
const exampleRows = new Circuit(circuitTemplates.first_not).truthTable();
let exampleInput = 0;
let hideExample = false;
function updateExample() {
    const visible = !hideExample && !circuit.gates.length && mode === 'drag';
    byId('quickStartGuide').hidden = !visible;
    byId('previewTable').hidden = !visible;
    if (!visible) {
        byId('previewTable').querySelector('tbody').replaceChildren();
        return;
    }
    const button = byId('previewSwitch');
    button.querySelector('b').textContent = exampleInput;
    button.setAttribute('aria-pressed',String(!!exampleInput));
    byId('example').classList.toggle('high',!!exampleInput);
    byId('exampleOutput').textContent = exampleRows[exampleInput].outputs[0];
    const body = byId('previewTable').querySelector('tbody');
    body.replaceChildren();
    for (const {inputs,outputs} of exampleRows) {
        const tr = body.insertRow();
        if (inputs[0] === exampleInput) tr.setAttribute('aria-current','true');
        tr.insertCell().textContent = inputs[0];
        tr.insertCell().textContent = outputs[0];
    }
}
byId('previewSwitch').onclick = () => { exampleInput = 1-exampleInput; updateExample(); };
byId('printCircuit').onclick = () => window.print();

function setMode(next) {
    // 編集に戻るときは再生だけを終了し、回路・予想・編集履歴はそのまま残す。
    if (step !== null) {
        pause();
        step = null;
        displayStep();
    }
    const placingChanged = (mode in names) !== (next in names);
    mode = next;
    keyboardGate = undefined;
    tap = null;
    pan = null;
    drag = null;
    startPin = null;
    pointer = null;
    for (const button of document.querySelectorAll('[data-gate], [data-mode]')) {
        button.setAttribute('aria-pressed', String((button.dataset.gate || button.dataset.mode) === mode));
    }
    const instructions = {
        drag: circuit.gates.length ? '入力で0と1を切り替え、ドラッグで部品を移動します。'
            : '自分で作るには、上の部品を選んで盤面に置きます。',
        connect: '接続　右のピンを選び、次に別の部品の左のピンを選びます。',
        delete: '削除　消したい配線または部品を押してください。',
    };
    notice(instructions[next] || '配置　' + names[next] + 'を置く場所を押します。配線は「接続」で始めます。');
    updateExample();
    if (placingChanged) resize();
    else draw();
}

// 共有端末の自動保存と、授業で受け渡すファイルを区別する。
function snapshotForSave(file = false) {
    const data = circuit.snapshot(result);
    const state = view();
    if (state.lesson) data.lesson = true;
    if (!file) return data;
    if (state.output !== undefined) data.output = state.output;
    else if (showSignals) data.watch = circuit.connections[observedIndex()];
    if (state.prediction) {
        data.prediction = {
            inputIds: circuit.inputs.map(g => g.id),
            outputIds: circuit.outputs.map(g => g.id),
            editing: state.prediction.editing,
            guesses: state.prediction.guesses,
        };
    }
    return data;
}

function restoreCircuit(data, file = false) {
    const model = new Circuit(data);
    const state = view(model);
    state.lesson = data.lesson === true;
    if (!file) return model;
    const wire = model.connections[wireIndex(model,data.watch)];
    if (model.byId.get(data.output)?.type === 'OUTPUT') state.output = data.output;
    else if (wire && model.byId.get(wire.fromGateId).type !== 'INPUT') state.wire = wire;

    // 行列の形と入出力の順序が合う予想だけを使う。結果と経路は毎回求め直す。
    const prediction = data.prediction;
    if (!prediction) return model;
    const sameOrder = (ids,gates) => Array.isArray(ids) && ids.length === gates.length
        && gates.every((gate,i) => ids[i] === gate.id);
    const {editing, guesses, inputIds, outputIds} = prediction;
    if (typeof editing === 'boolean' && sameOrder(inputIds,model.inputs) && sameOrder(outputIds,model.outputs)
        && Array.isArray(guesses) && guesses.length && guesses.length === model.inputPatterns().length
        && guesses.every(row => Array.isArray(row) && row.length === model.outputs.length
            && row.every(bit => bit === 0 || bit === 1 || bit === null))) {
        state.prediction = {editing, guesses};
    }
    return model;
}

function persist() {
    try {
        if (circuit.gates.length) localStorage.setItem(storageKey, JSON.stringify(snapshotForSave()));
        else localStorage.removeItem(storageKey);
    } catch {
        byId('storageNotice').classList.add('warning');
        byId('storageNotice').textContent = '自動保存不可。保存を利用してください。';
    }
}

function pause(holdPosition = false) {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    if (!holdPosition) progress = null;
}

function pausePlayback() {
    if (frame === null) return;
    pause(true);
    displayStep();
}

function play() {
    progress ??= 0;
    lastFrame = performance.now();
    frame = requestAnimationFrame(advanceFlow);
    displayStep();
}

function advanceFlow(now) {
    // 途中で速さを変えても、配線上の現在位置から進める。
    progress += Math.max(0, now - lastFrame) / Number(stepDuration.value);
    lastFrame = now;
    if (progress >= 1) {
        progress = 0;
        step++;
        displayStep();
    } else {
        positionSignals();
    }
    if (frame !== null) frame = requestAnimationFrame(advanceFlow);
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden) pausePlayback();
});
reducedMotion.addEventListener('change', draw);

function historyEntry() {
    if (!circuit.feedback) return circuit;
    const copy = new Circuit(circuit.snapshot(result));
    views.set(copy,view());
    return copy;
}

function commit(next, { remember = true, retainSignals = false } = {}) {
    if (remember) {
        redoStack.length = 0;
        undoStack.push(historyEntry());
        if (undoStack.length > 50) undoStack.shift();
    }
    pause();
    step = null;
    tap = null;
    startPin = null;
    drag = null;
    if (reference && (next.feedback || next.inputs.length !== reference.inputs
        || next.outputs.length !== reference.outputs)) reference = null;
    circuit = next;
    result = circuit.evaluate(undefined, retainSignals ? result.values : undefined);
    persist();
    render();
}

function edit(change, retainSignals = false) {
    const data = structuredClone(circuit.toJSON());
    change(data);
    try {
        const next = new Circuit(data);
        // 部品を削除した後は同じ番号が再利用されるため、消えた線を引き継がない。
        if (next.gates.length === circuit.gates.length && next.feedback === circuit.feedback) views.set(next,view());
        else {
            view(next).wire = next.connections[wireIndex(next,view().wire)];
            if (next.byId.get(view().output)?.type === 'OUTPUT') view(next).output = view().output;
            if (!next.feedback && next.inputs.length === circuit.inputs.length && next.outputs.length === circuit.outputs.length) {
                view(next).prediction = view().prediction;
            }
        }
        commit(next, { retainSignals });
        return true;
    } catch (error) {
        notice(error.message, true);
        return false;
    }
}

function toggleInput(id) {
    if (mode === 'connect') setMode('drag');
    edit(data => {
        const gate = data.gates.find(item => item.id === id);
        gate.outputValue = 1 - gate.outputValue;
    }, true);
}

// 同じ座標系を描画とポインター判定の両方に使う。
function resize() {
    const width = Math.max(board.clientWidth, ...circuit.gates.map(g => g.x + gateWidth + 18));
    const bottom = Math.max(0,...circuit.gates.map(g => g.y + gateHeight + 18));
    const compact = fitToBoard && circuit.complete && !(mode in names) && board.clientWidth;
    board.style.setProperty('--fit-height', compact ? Math.ceil(bottom*board.clientWidth/width+4)+'px' : '310px');
    const height = Math.max(board.clientHeight, bottom);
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

function onWire({from, to, bend}, t) {
    const u = 1-t;
    return {
        x:u**3*from.x + 3*u*u*t*(from.x+bend) + 3*u*t*t*(to.x-bend) + t**3*to.x,
        y:(u**3 + 3*u*u*t)*from.y + (3*u*t*t + t**3)*to.y
    };
}

// 通過する線が別のゲートの入出力に見えないよう、空いている高さを探す。
function bypass(path, height) {
    const {from,to} = path;
    const obstacles = [];
    for (const gate of circuit.gates) {
        if (gate === from.gate || gate === to.gate) continue;
        const {x,y} = gatePosition(gate);
        if (x-10 >= to.x || x+gateWidth+10 <= from.x) continue;
        obstacles.push({left:x-10,right:x+gateWidth+10,top:y-10,bottom:y+gateHeight+10});
    }
    const blocks = (a,b,o) => Math.min(a.x,b.x)<o.right && Math.max(a.x,b.x)>o.left
        && Math.min(a.y,b.y)<o.bottom && Math.max(a.y,b.y)>o.top;
    const nearby = obstacles.filter(o => blocks(from,to,o));
    if (!nearby.length) return;
    let prev = from;
    for (let i=1; i<=24; i++) {
        const point = onWire(path,i/24);
        if (nearby.some(o => blocks(prev,point,o))) {
            // 狭いすき間では隣の部品の手前で曲げる。上下ピンへの縦線をずらす。
            const gap = (to.x-from.x)/3;
            const start = {x:from.x+Math.min(22,gap),y:from.y};
            const end = {x:to.x-Math.min(to.index ? 36 : 22,gap),y:to.y};
            for (const o of obstacles) {
                if (o.left>from.x) start.x = Math.min(start.x,o.left);
                if (o.right<to.x) end.x = Math.max(end.x,o.right);
            }
            const length = y => Math.abs(y-from.y)+Math.abs(y-to.y);
            const levels = obstacles.flatMap(o => [o.bottom+12,o.top-12])
                .filter(y => y>7 && y<height-7).sort((a,b) => length(a)-length(b));
            for (const y of levels) {
                const a = {x:start.x,y}, b = {x:end.x,y};
                if (obstacles.some(o => blocks(from,start,o) || blocks(start,a,o)
                    || blocks(a,b,o) || blocks(b,end,o) || blocks(end,to,o))) continue;
                return routedWire([from,start,a,b,end,to]);
            }
            return;
        }
        prev = point;
    }
}

// 描画・当たり判定・信号の移動に同じ経路を使う。固定の数字は迂回部分の中央に置く。
function routedWire(points, reverse = false) {
    const d = 'M' + points.map(p => p.x + ' ' + p.y).join('L');
    return {d, curve:new Path2D(d), from:points[2], to:points[3], bend:0, reverse};
}

function wirePath(wire, width=canvas.width/scale, height=canvas.height/scale) {
    const from = pins(circuit.byId.get(wire.fromGateId)).at(-1);
    const to = pins(circuit.byId.get(wire.toGateId))[wire.toPin];
    const bend = Math.min(75, Math.abs(to.x - from.x) / 2);
    if (to.x <= from.x) {
        // 戻り線は部品の外まで出し、入力側のピンまで追えるようにする。
        const rise = to.y - from.y;
        const left = Math.max(3, to.x - 21);
        const right = Math.min(width - 3, from.x + 21);
        const detour = Math.max(from.y, to.y) + 47;
        const level = detour < height - 10 ? detour : Math.min(from.y, to.y) - 47;
        const a = { x: right, y: Math.abs(rise) < 85 ? level : from.y + Math.sign(rise) * 39 };
        const b = { x: left, y: Math.abs(rise) < 85 ? level : to.y - Math.sign(rise) * 31 };
        return routedWire([from,{x:right,y:from.y},a,b,{x:left,y:to.y},to],true);
    }
    const route = bypass({from,to,bend},height);
    if (route) return route;
    const d = `M${from.x} ${from.y}C${from.x+bend} ${from.y} ${to.x-bend} ${to.y} ${to.x} ${to.y}`;
    return { d, curve:new Path2D(d), from, to, bend };
}

// 曲線上を少しずつずらして、交差する線や部品の上に信号値が重ならないようにする。
function signalPosition(ctx, path, taken, paths) {
    const {reverse,curve} = path;
    const candidates = reverse ? [.25, .75, .35, .65] : [.5, .35, .65, .25, .75, .15, .85];
    for (const t of candidates) {
        const {x,y} = onWire(path,t);
        if (taken.some(point => Math.hypot(point.x - x, point.y - y) < 27)) continue;
        if (circuit.gates.some(g => {
            const p = gatePosition(g);
            return x > p.x - 19 && x < p.x + gateWidth + 19 && y > p.y - 13 && y < p.y + gateHeight + 13;
        })) continue;
        if (paths.some(p => p.curve !== curve && ctx.isPointInStroke(p.curve,x,y))) continue;
        taken.push({x,y});
        return {x,y};
    }
    return null;
}

function disk(ctx, x, y, radius, color) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
}

function draw() {
    drawCircuit(canvas,scale);
}

// 段階が変わったときだけ経路を作り、各フレームでは移動中の線と数字だけを更新する。
function prepareFlow(paths, values) {
    flow.replaceChildren();
    tracks = [];
    const moving = new Set();
    if (progress === null || reducedMotion.matches) return moving;
    flow.setAttribute('viewBox', `0 0 ${canvas.width/scale} ${canvas.height/scale}`);
    flow.style.width = canvas.style.width;
    flow.style.height = canvas.style.height;
    const sources = new Set(result.steps[step].gates.map(gate => gate.id));
    const watched = byId('wireWatch').hidden ? undefined : observedIndex();
    const svg = tag => document.createElementNS(flow.namespaceURI,tag);
    for (const [i,wire] of circuit.connections.entries()) {
        const value = values.get(wire.fromGateId);
        if (value == null || !sources.has(wire.fromGateId) || (activePath && !activePath.wires.has(wire))) continue;
        moving.add(wire);
        const trail = svg('g');
        const line = svg('path');
        line.setAttribute('d',paths[i].d);
        // 動く線にも下地を置き、交差する線と合流して見えるのを防ぐ。
        const edge = line.cloneNode();
        edge.classList.add('edge');
        if (activePath || watched === i) edge.classList.add('traced');
        trail.append(edge,line);
        const marker = svg('g');
        if (value === 1) {
            line.classList.add('high');
            marker.classList.add('high');
        }
        const dot = svg('circle');
        dot.setAttribute('r',showSignals ? 13 : 6);
        marker.append(dot);
        if (showSignals) {
            const text = svg('text');
            text.setAttribute('y',6);
            text.textContent = value;
            marker.append(text);
        }
        tracks.push({line,trail,marker});
        flow.append(trail);
    }
    // 分岐や交差でも数字を線の手前に重ねる。
    for (const {marker} of tracks) flow.append(marker);
    for (const track of tracks) track.length = track.line.getTotalLength();
    positionSignals();
    return moving;
}

function positionSignals() {
    // 反転・演算後の値が読み取れるよう、次の移動の前に少し間を置く。
    const t = Math.max(0,(progress - .16) / .84);
    const size = Math.min(1.45,Math.max(1,1/zoom)) * Math.min(1,.5+5*t,.5+5*(1-t));
    for (const track of tracks) track.point = track.line.getPointAtLength(track.length*t);
    for (const {trail,marker,length,point} of tracks) {
        trail.setAttribute('stroke-dasharray',`${length*t} ${length+1}`);
        marker.setAttribute('transform',`translate(${point.x} ${point.y}) scale(${size})`);
    }
}

// 端子位置と操作範囲は固定のまま、道具・盤面・印刷で同じ論理記号を使う。
function drawGate(ctx,gate,color,value) {
    const {x,y} = gatePosition(gate);
    const key = {INPUT:'blue', OUTPUT:'terminal', AND:'gate', OR:'or', NOT:'inverter'}[gate.type];
    const terminal = gate.type === 'INPUT' || gate.type === 'OUTPUT';
    const ink = color(key);
    ctx.save();
    ctx.translate(x,y);
    const edge = {INPUT:'signal', OUTPUT:'or'};
    ctx.strokeStyle = terminal ? color(edge[gate.type]) : ink;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.fillStyle = terminal ? ink : color(key+'-fill');
    ctx.beginPath();
    let center = 40;
    if (gate.type === 'AND') {
        ctx.moveTo(1,2);
        ctx.arc(50,30,28,-Math.PI/2,Math.PI/2);
        ctx.lineTo(1,58);
        ctx.closePath();
    } else if (gate.type === 'OR') {
        ctx.moveTo(1,2);
        ctx.quadraticCurveTo(25,30,1,58);
        ctx.quadraticCurveTo(57,60,79,30);
        ctx.quadraticCurveTo(57,0,1,2);
        ctx.closePath();
        ctx.fillStyle = ink;
        for (const level of [20,40]) ctx.fillRect(0,level-1.25,12,2.5);
        ctx.fillStyle = color(key+'-fill');
    } else if (gate.type === 'NOT') {
        ctx.moveTo(1,0);
        ctx.lineTo(64,30);
        ctx.lineTo(1,60);
        ctx.closePath();
        ctx.moveTo(76,30);
        ctx.arc(70,30,6,0,2*Math.PI);
        center = 23;
    } else {
        ctx.roundRect(1,1,78,58,gate.type === 'INPUT' ? 6 : [6,29,29,6]);
    }
    ctx.fill();
    ctx.stroke();
    const narrow = gate.type === 'NOT';
    ctx.fillStyle = terminal ? '#fff' : ink;
    ctx.font = narrow ? 'bold 13px sans-serif' : 'bold 16px sans-serif';
    ctx.fillText(label(gate),center,value === undefined ? 30 : narrow ? 23 : 18,narrow ? 32 : 56);
    if (value !== undefined) {
        ctx.font = narrow ? 'bold 17px sans-serif' : 'bold 22px sans-serif';
        ctx.fillText(value,center,narrow ? 39 : 42);
    }
    ctx.restore();
}

function drawPin(ctx,pin,values,color,printing,waiting) {
    const {x,y,gate,output,index} = pin;
    const source = output ? gate.id : circuit.sources.get(gate.id)[index];
    const selected = !printing && startPin?.gate === gate && output;
    const available = !printing && mode === 'connect' && (startPin ? !output && startPin.gate !== gate : output);
    if (selected || available) {
        disk(ctx,x,y,output ? 12 : 10,selected ? color('trace') : color('available'));
    }
    disk(ctx,x,y,8,color('surface'));
    if (source === null) {
        disk(ctx,x,y,6.5,color('error'));
        ctx.fillStyle = color('surface');
        ctx.fillRect(x-4,y-1,8,2);
        ctx.fillRect(x-1,y-4,2,8);
    } else {
        const high = !waiting && values.get(source) === 1;
        disk(ctx,x,y,6,high ? color('signal') : color('wire'));
        if (!high) disk(ctx,x,y,3.5,color('surface'));
    }
}

function drawCircuit(canvas,scale,printing=false) {
    const ctx = canvas.getContext('2d');
    const styles = getComputedStyle(document.documentElement);
    const paper = {
        signal:'#075bb8', wire:'#45566a', error:'#ae2536', tint:'#fff', surface:'#fff', muted:'#526276',
        blue:'#075bb8', terminal:'#006759', gate:'#173e78', 'gate-fill':'#e8f2ff', or:'#006759',
        'or-fill':'#e3f7f4', inverter:'#603d9a', 'inverter-fill':'#f3edff', trace:'#ffc24e',
    };
    const color = key => (printing && paper[key]) || styles.getPropertyValue('--' + key).trim();
    const signal = color('signal');
    const wireColor = color('wire');
    const predicting = view().prediction?.editing;
    const values = predicting ? new Map(circuit.inputs.map(g => [g.id,g.outputValue]))
        : step === null ? result.values : result.steps[step].values;
    ctx.save();
    ctx.setTransform(scale,0,0,scale,0,0);
    const width = canvas.width / scale;
    const height = canvas.height / scale;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = color('grid');
    for (let x = 10; !printing && x < width; x += 20) {
        for (let y = 10; y < height; y += 20) ctx.fillRect(x,y,1.4,1.4);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!circuit.gates.length && mode === 'drag' && byId('quickStartGuide').hidden) {
        ctx.fillStyle = color('muted');
        ctx.font = '14px sans-serif';
        ctx.fillText('部品を選び、ここに配置します', width/2, height/2);
    }
    const paths = circuit.connections.map(w => wirePath(w,width,height));
    const moving = printing ? new Set() : prepareFlow(paths,values);
    const waiting = new Set();
    const watched = byId('wireWatch').hidden ? undefined : observedIndex();
    for (const [i,wire] of circuit.connections.entries()) {
        if (moving.has(wire)) waiting.add(wire.toGateId + ':' + wire.toPin);
        const value = moving.has(wire) ? null : values.get(wire.fromGateId);
        const thickness = value === 1 ? 4.5 : 2.5;
        // 交差する2本の境界を空け、出力ピンからの分岐と区別する。
        ctx.strokeStyle = color('tint');
        ctx.setLineDash([]);
        ctx.lineWidth = thickness + 5;
        ctx.stroke(paths[i].curve);
        if (activePath?.wires.has(wire)) {
            ctx.strokeStyle = color('trace');
            ctx.lineWidth = thickness + 8;
            ctx.stroke(paths[i].curve);
        }
        if (watched === i) {
            ctx.strokeStyle = '#ffb52e';
            ctx.lineWidth = thickness + 10;
            ctx.stroke(paths[i].curve);
        }
        ctx.lineWidth = thickness;
        ctx.setLineDash(value == null ? [5,5] : []);
        ctx.strokeStyle = value === 1 ? signal : wireColor;
        ctx.stroke(paths[i].curve);
    }
    ctx.setLineDash([]);
    if (showSignals && !predicting) {
        // 交差点を接続点と誤読しないよう、他の配線から離して数値を描く。
        const labels = [];
        ctx.save();
        ctx.resetTransform();
        ctx.lineWidth = 28;
        const positions = paths.map(path => signalPosition(ctx,path,labels,paths));
        ctx.restore();
        for (const [i,point] of positions.entries()) {
            if (!point || moving.has(circuit.connections[i])) continue;
            const {x,y} = point;
            const value = values.get(circuit.connections[i].fromGateId);
            if (activePath?.wires.has(circuit.connections[i])) disk(ctx,x,y,15,color('trace'));
            if (watched === i) disk(ctx,x,y,16,'#ffb52e');
            disk(ctx,x,y,12,value === 1 ? '#106cc6' : '#546276');
            if (value !== 1) disk(ctx,x,y,10,'#fff');
            ctx.fillStyle = value === 1 ? '#fff' : '#26384f';
            ctx.font = 'bold 16px sans-serif';
            ctx.fillText(valueText(value), x,y);
        }
    }
    if (!printing && startPin && pointer) {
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
        const highlight = step !== null && result.steps[step].gates.includes(gate)
            && (!activePath || activePath.gates.has(gate.id));
        const uncertainLoop = circuit.loopGates.includes(gate) && result.values.get(gate.id) === null;
        if (highlight || uncertainLoop || (!printing && keyboardGate === gate.id)) {
            ctx.lineWidth = 3;
            ctx.strokeStyle = uncertainLoop ? color('error') : '#da8400';
            ctx.strokeRect(x-4, y-4, gateWidth+8, gateHeight+8);
        }
        if (activePath && gate.id === view().output) {
            ctx.strokeStyle = color('trace');
            ctx.lineWidth = 4;
            ctx.strokeRect(x-4,y-4,gateWidth+8,gateHeight+8);
        }
        const show = gate.type === 'INPUT' || gate.type === 'OUTPUT' || (showSignals && !predicting);
        const value = predicting && gate.type === 'OUTPUT' ? '?' : valueText(values.get(gate.id));
        drawGate(ctx,gate,color,show ? value : undefined);
        for (const pin of pins(gate)) {
            drawPin(ctx,pin,values,color,printing,!pin.output && waiting.has(gate.id + ':' + pin.index));
        }
    }
    ctx.restore();
}

// 拡大中でも全端子を紙面に収め、編集中の表示倍率とスクロール位置を保つ。
let printPosition;
window.addEventListener('beforeprint', () => {
    if (!printPosition) printPosition = [board.scrollLeft,board.scrollTop];
    if (progress !== null) { pause(); displayStep(); }
    const paper = byId('printCanvas');
    const width = Math.max(360,...circuit.gates.map(g => g.x+gateWidth+32));
    const height = Math.max(140,...circuit.gates.map(g => g.y+gateHeight+42));
    const factor = Math.min(3,4096/Math.max(width,height));
    paper.width = Math.ceil(width*factor);
    paper.height = Math.ceil(height*factor);
    drawCircuit(paper,factor,true);
    const selected = !byId('wireWatch').hidden && watchWire.value
        ? '途中の信号　'+watchWire.selectedOptions[0].text : '';
    byId('printWire').textContent = [activePath ? label(circuit.byId.get(view().output))+'への経路' : '',selected].filter(Boolean).join('　／　');
});
window.addEventListener('afterprint', () => {
    const pos = printPosition;
    printPosition = null;
    byId('printCanvas').width = 0;
    if (pos) requestAnimationFrame(() => { resize(); board.scrollTo(...pos); });
});

function position(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom };
}

function pinName(gate, index) {
    return label(gate) + (inputCount[gate.type] === 2 ? (index ? '・下' : '・上') : '');
}

const wireEditor = byId('wireEditor');
const wireSource = byId('wireSource');
const wireTarget = byId('wireTarget');

function wireSelection() {
    const from = circuit.byId.get(Number(wireSource.value));
    const [id, index] = wireTarget.value.split(':').map(Number);
    const to = circuit.byId.get(id);
    const current = circuit.byId.get(circuit.sources.get(id)?.[index]);
    return { from, to, index, current };
}

function reviewWire() {
    const { from, to, current } = wireSelection();
    const status = byId('wireStatus');
    const apply = byId('applyWire');
    byId('removeWire').disabled = !current;
    apply.disabled = !from || !to || from === to || current === from;
    apply.textContent = current ? '付け替える' : 'つなぐ';
    if (!to) status.textContent = '接続先のピンを選んでください。';
    else if (from === to) status.textContent = '同じ部品にはつなげません。';
    else if (current) status.textContent = '現在は' + label(current) + 'から接続しています。';
    else status.textContent = 'このピンは未接続です。';
}

function openWires(from, to, index, branches, keyboard = false) {
    setMode('drag');
    wireSource.replaceChildren(new Option('接続元を選択', ''));
    wireTarget.replaceChildren(new Option(to ? label(to) + 'のピンを選択' : '接続先を選択', ''));
    for (const gate of circuit.gates) {
        if (gate.type !== 'OUTPUT') wireSource.add(new Option(label(gate), gate.id));
        circuit.sources.get(gate.id).forEach((_, i) => {
            if (branches && !branches.some(w => w.toGateId === gate.id && w.toPin === i)) return;
            if (!to || gate === to) wireTarget.add(new Option(pinName(gate,i), gate.id + ':' + i));
        });
    }
    wireSource.value = from ? String(from.id) : '';
    wireTarget.value = to && index !== undefined ? to.id + ':' + index : '';
    if (branches?.length === 1) wireTarget.selectedIndex = 1;
    // キー操作では候補を並べ、現在の選択を見ながら矢印で移れるようにする。
    for (const field of [wireSource,wireTarget]) {
        if (keyboard) field.size = Math.min(5, field.options.length);
        else field.removeAttribute('size');
    }
    reviewWire();
    wireEditor.showModal();
    (from ? wireTarget : wireSource).focus();
}

function changeWire(from, to, index) {
    const name = pinName(to,index);
    if (edit(data => {
        const i = data.connections.findIndex(w => w.toGateId === to.id && w.toPin === index);
        if (!from) data.connections.splice(i,1);
        else {
            const wire = {fromGateId:from.id, fromPin:0, toGateId:to.id, toPin:index};
            if (i === -1) data.connections.push(wire);
            else data.connections[i] = wire;
        }
    })) {
        setMode('drag');
        notice(from ? label(circuit.byId.get(from.id)) + ' → ' + name + ' に接続しました。'
            : name + ' の配線を外しました。');
    }
}

byId('editWires').onclick = event => openWires(startPin?.gate,null,null,null,event.detail === 0);
wireSource.onchange = wireTarget.onchange = reviewWire;
byId('cancelWire').onclick = () => wireEditor.close();
byId('applyWire').onclick = () => {
    const { from, to, index } = wireSelection();
    wireEditor.close();
    changeWire(from, to, index);
};
byId('removeWire').onclick = () => {
    const { to, index } = wireSelection();
    wireEditor.close();
    changeWire(null, to, index);
};

function connect(pin, touch, ambiguous) {
    if (!startPin) {
        if (!pin.output) return notice('接続　先に右の出力ピンを押してください。', true);
        setMode('connect');
        startPin = pin;
        notice(label(pin.gate) + 'から接続　＋は空き、二重丸は付け替え。Escで中止します。');
    } else {
        const from = startPin.gate;
        startPin = null;
        pointer = null;
        if (pin.output) notice('出力同士はつなげません。右の出力ピンから選び直してください。', true);
        else if (from === pin.gate) notice('同じ部品にはつなげません。接続元から選び直してください。', true);
        else if (ambiguous || (touch && zoom < .85 && inputCount[pin.gate.type] === 2)) {
            openWires(from, pin.gate);
        } else if (circuit.sources.get(pin.gate.id)[pin.index] !== null) {
            openWires(from, pin.gate, pin.index);
        } else changeWire(from, pin.gate, pin.index);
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
        const matches = circuit.connections.filter(wire => {
            const { curve } = wirePath(wire);
            return ctx.isPointInStroke(curve,point.x,point.y);
        });
        ctx.restore();
        if (matches.length > 1) notice('配線が重なっています。線が離れた場所を押すか、「配線を編集」で接続先を選んでください。', true);
        else if (matches.length === 1) edit(data => data.connections.splice(circuit.connections.indexOf(matches[0]),1));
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

function place(type, spot) {
    const id = Math.max(0,...circuit.gates.map(g => g.id))+1;
    if (!edit(data => data.gates.push({id, type, ...spot, outputValue:0}))) return;
    setMode(mode);
    return circuit.byId.get(id);
}

// キーで選んだ部品は入力、演算、出力の列に置く。ピン間の余白も残す。
function placeWithKeys(type) {
    setMode('drag');
    const cols = board.clientWidth < 540 ? 3 : 4;
    const column = type === 'INPUT' ? 0 : type === 'OUTPUT' ? cols-1 : 1;
    for (let i=0; i<256; i++) {
        const spot = {x:16 + ((column + Math.floor(i/3)) % cols)*(cols===3 ? 122 : 144),
            y:34 + (i%3 + Math.floor(i/(3*cols))*3)*110};
        if (circuit.gates.some(g => Math.abs(g.x-spot.x)<112 && Math.abs(g.y-spot.y)<78)) continue;
        fitToBoard = true;
        const gate = place(type,spot);
        if (gate) notice(label(gate) + 'を配置しました。「配線を編集」でピンを選べます。');
        return;
    }
    notice('空いている場所がありません。部品を移動してください。',true);
}

function announceGate() {
    const gate = circuit.byId.get(keyboardGate);
    notice((gate ? label(gate) + '　' : '') + '← → で部品を選択、Shift＋矢印で移動、Deleteで削除。配線は次の「配線を編集」で選びます。');
    if (gate) {
        const x = (gate.x+40)*zoom, y = (gate.y+30)*zoom;
        board.scrollTo(x-board.clientWidth/2,y-board.clientHeight/2);
    }
    draw();
}
board.addEventListener('focus',() => {
    if (board.matches(':focus-visible')) announceGate();
});
board.addEventListener('blur',() => {
    if (keyboardGate !== undefined) setMode('drag');
});
board.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || !circuit.gates.length) return;
    const key = event.key;
    const gate = circuit.byId.get(keyboardGate);
    const delta = {ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20]}[key];
    if (gate && key === 'Delete') {
        event.stopPropagation();
        event.preventDefault();
        if (!event.repeat) {
            keyboardGate = undefined;
            removeAt(gate);
            notice('部品を削除しました。「元に戻す」で戻せます。');
        }
        return;
    }
    if (!delta || (!event.shiftKey && !delta[0])) return;
    event.preventDefault();
    if (!event.shiftKey) {
        setMode('drag');
        const gates = circuit.gates;
        const index = gate ? gates.indexOf(gate) : delta[0]>0 ? -1 : 0;
        keyboardGate = gates[(index + Math.sign(delta[0]) + gates.length) % gates.length].id;
    } else if (gate) {
        const spot = {x:gate.x+delta[0], y:gate.y+delta[1]};
        if (spot.x<9 || spot.y<9 || spot.x>4000 || spot.y>4000 || overlaps(spot,gate.id)) {
            return notice('その位置には移動できません。',true);
        }
        edit(data => Object.assign(data.gates.find(g => g.id===gate.id),spot),true);
    }
    announceGate();
});

function hitTest(point, touch) {
    const gates = [...circuit.gates].reverse();
    const gate = gates.find(g => point.x >= g.x && point.x <= g.x+gateWidth && point.y >= g.y && point.y <= g.y+gateHeight);
    const distance = p => Math.hypot(p.x-point.x,p.y-point.y)*zoom;
    const nearby = gates.flatMap(pins).filter(p => distance(p) <= Math.min(zoom*25,touch ? 15 : 10))
        .sort((a,b) => distance(a) - distance(b));
    const [pin, next] = nearby;
    const ambiguous = next && distance(next) - distance(pin) < (touch ? 6 : 2);
    return {gate, pin, ambiguous, next};
}

function tapBoard(point, touch) {
    const {gate, pin, ambiguous, next} = hitTest(point,touch);
    if (mode in names) {
        const spot = bounded(point.x-40,point.y-30);
        if (pin || overlaps(spot)) return notice('配置　部品が重ならない場所を選んでください。', true);
        return place(mode,spot);
    }
    if (ambiguous && next.gate !== pin.gate) return openWires(startPin?.gate);
    if (mode === 'delete' && pin) {
        if (!pin.output) return openWires(null, pin.gate, ambiguous ? undefined : pin.index);
        const branches = circuit.connections.filter(w => w.fromGateId === pin.gate.id);
        if (branches.length) return openWires(pin.gate,null,null,branches);
        return notice('このピンに配線はありません。部品を消すには中央を押します。');
    }
    if (mode === 'delete') return removeAt(gate, point);
    if (pin) return connect(pin, touch, ambiguous);
    if (mode === 'connect') {
        if (startPin && gate && gate.type !== 'INPUT') {
            return openWires(startPin.gate, gate, inputCount[gate.type] === 1 ? 0 : undefined);
        }
        setMode('drag');
        return;
    }
}

// pointerup で開いたダイアログに、同じタップから生成されるクリックを通さない。
canvas.addEventListener('touchend', event => {
    if (event.cancelable) event.preventDefault();
}, {passive:false});
canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const point = position(event);
    const touch = event.pointerType === 'touch';
    const {gate, pin} = hitTest(point,touch);
    canvas.setPointerCapture(event.pointerId);
    if (mode === 'drag' && gate && !pin) {
        drag = { id: gate.id, pointerId: event.pointerId, origin: point, moved: false };
    } else {
        // 指を離すまで配置・配線・削除を確定しない。動かしたときは操作を取り消す。
        tap = { id:event.pointerId, point, touch };
        if (!gate && !pin && (board.scrollWidth > board.clientWidth || board.scrollHeight > board.clientHeight)) {
            pan = { x: event.clientX + board.scrollLeft, y: event.clientY + board.scrollTop, id: event.pointerId };
        }
    }
});

canvas.addEventListener('pointermove', event => {
    if (!event.isPrimary) return;
    pointer = position(event);
    if (tap && Math.hypot(pointer.x-tap.point.x, pointer.y-tap.point.y)*zoom > 8) tap = null;
    if (!tap && pan?.id === event.pointerId) {
        board.scrollTo(pan.x - event.clientX, pan.y - event.clientY);
        return;
    }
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
    if (tap?.id === event.pointerId) {
        const {point, touch} = tap;
        tap = null;
        const end = position(event);
        if (Math.hypot(end.x-point.x,end.y-point.y)*zoom <= 8) tapBoard(point,touch);
        return;
    }
    if (!drag || event.pointerId !== drag.pointerId) return;
    const {id, moved, position: spot} = drag;
    drag = null;
    const gate = circuit.byId.get(id);
    if (moved && !overlaps(spot,id)) {
        edit(data => Object.assign(data.gates.find(item => item.id === id), spot), true);
    } else if (!moved && gate.type === 'INPUT') toggleInput(id);
    else if (!moved && gate.type === 'OUTPUT' && canTrace()) chooseOutput(gate.id);
    else draw();
});
canvas.addEventListener('pointercancel', () => { tap = null; pan = null; drag = null; draw(); });

const watchWire = byId('watchWire');
function canTrace() {
    return showSignals && !view().prediction?.editing && circuit.complete && !circuit.feedback && circuit.inputs.length<=4;
}
// 経路と単独の配線は排他的に選択する。段階表示の途中でも同じ対象に切り替える。
function selectObservation({output,wire}) {
    Object.assign(view(),{output,wire});
    updateTable();
    displayStep();
}
function chooseOutput(id) {
    if (mode !== 'drag') setMode('drag');
    selectObservation({output:view().output === id ? undefined : id});
}
byId('routeLabel').onclick = () => {
    const target = view().output;
    chooseOutput(target);
    byId('truthTableContent').querySelector('[data-output="'+target+'"]')?.focus({preventScroll:true});
};
watchWire.onchange = () => {
    selectObservation({wire:watchWire.value ? circuit.connections[Number(watchWire.value)] : undefined});
};
byId('dropWire').onclick = () => {
    reference = null;
    updateTable();
    watchWire.focus({preventScroll:true});
};

function updateWireWatch(rows) {
    const chosen = observedIndex();
    watchWire.replaceChildren(new Option('配線を選択',''));
    const panel = byId('wireWatch');
    panel.hidden = true;
    const comparison = byId('wireReference');
    comparison.hidden = true;
    byId('referenceName').textContent = '';
    byId('outputMatch').textContent = '';
    byId('signalMatch').textContent = '';
    const keep = byId('keepWire');
    keep.hidden = true;
    keep.onclick = null;
    if (!rows.length || !showSignals) return;

    // 入力から近い段を先に並べ、分岐先は上下のピンまで表示する。
    const stages = new Map();
    circuit.layers.forEach((layer,i) => layer.forEach(gate => stages.set(gate.id,i+1)));
    const options = circuit.connections.map((w,i) => ({wire:w,index:i,stage:stages.get(w.fromGateId)}))
        .filter(item => item.stage).sort((a,b) => a.stage-b.stage);
    for (const {wire,index,stage} of options) {
        const from = label(circuit.byId.get(wire.fromGateId));
        const to = pinName(circuit.byId.get(wire.toGateId),wire.toPin);
        watchWire.add(new Option(stage + '段目　' + from + ' → ' + to, index));
    }
    panel.hidden = !options.length && !reference;
    watchWire.value = chosen ?? '';
    watchWire.disabled = !options.length;
    if (reference) {
        comparison.hidden = false;
        byId('referenceName').textContent = '比較元　' + reference.name;
        if (chosen === undefined && options.length) {
            byId('outputMatch').textContent = 'この回路か別の回路で、比べる線を選びます。';
            return;
        }
        const different = rows.filter((row,i) => row.outputs.some((bit,j) => bit !== reference.rows[i].outputs[j]));
        byId('outputMatch').textContent = different.length
            ? '最終出力は' + rows.length + '行中' + different.length + '行で異なります'
            : '最終出力は全' + rows.length + '行で一致';
        if (chosen !== undefined) {
            const count = rows.filter((row,i) => row.signal !== reference.rows[i].signal).length;
            byId('signalMatch').textContent = count
                ? '途中は' + count + '行で異なります（二重線）'
                : '途中の値は全行で一致';
        }
    } else if (chosen !== undefined) {
        keep.hidden = false;
        keep.onclick = () => {
            reference = { name:watchWire.selectedOptions[0].text, rows,
                inputs:circuit.inputs.length, outputs:circuit.outputs.length };
            selectObservation({});
            watchWire.focus({preventScroll:true});
        };
    }
}

const predict = byId('predict');
predict.onclick = () => {
    const state = view();
    if (!state.prediction) state.prediction = {
        guesses:circuit.inputPatterns().map(() => circuit.outputs.map(() => null))
    };
    state.prediction.editing = !state.prediction.editing;
    setMode('drag');
    render();
    if (state.prediction.editing) byId('truthTableContent').querySelector('.guess').focus({preventScroll:true});
};
byId('endPrediction').onclick = () => {
    delete view().prediction;
    render();
    predict.focus({preventScroll:true});
};

function guessButton(inputs, index, output) {
    const button = document.createElement('button');
    const values = view().prediction.guesses[index];
    button.className = 'guess';
    const update = bit => {
        values[output] = bit;
        button.textContent = valueText(bit);
        button.setAttribute('aria-label','入力 '+inputs.join('、')+' の出力'+(output+1)+'の予想　'+(bit ?? '空欄'));
    };
    update(values[output]);
    button.onclick = event => {
        event.stopPropagation();
        update(values[output] === null ? 0 : values[output] === 0 ? 1 : null);
    };
    button.onkeydown = event => {
        if (event.key === '0' || event.key === '1' || ['Delete','Backspace'].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            update(event.key.length === 1 ? Number(event.key) : null);
        }
    };
    return button;
}

function reviewPrediction(rows) {
    const prediction = view().prediction;
    const status = byId('predictionResult');
    const trace = byId('traceDifference');
    trace.hidden = true;
    trace.onclick = null;
    trace.textContent = '';
    status.textContent = '';
    predict.hidden = !circuit.inputs.length || !circuit.outputs.length || circuit.feedback || circuit.inputs.length > 4;
    predict.disabled = !!prediction?.editing && !circuit.complete;
    predict.textContent = prediction ? (prediction.editing ? '答え合わせ' : '予想を直す') : '出力を予想';
    byId('prediction').hidden = !prediction;
    if (!prediction) return;
    if (prediction.editing) {
        status.textContent = '出力を押して – → 0 → 1 と切り替えます。';
        return;
    }
    if (!rows.length) return;
    let count = 0, differences = 0;
    rows.forEach((row,i) => row.outputs.forEach((actual,j) => {
        const guess = prediction.guesses[i][j];
        if (guess === null) return;
        count++;
        if (guess === actual) return;
        differences++;
        if (differences > 1) return;
        trace.hidden = false;
        trace.textContent = '入力 '+row.inputs.join(', ')+' の出力'+(j+1)+'を追う';
        trace.onclick = () => {
            byId('truthTableContent').querySelector('tbody').rows[i].click();
            selectObservation({output:circuit.outputs[j].id});
            startSimulation(false);
            byId('stepForward').focus({preventScroll:true});
        };
    }));
    status.textContent = differences ? '予想した'+count+'か所のうち'+differences+'か所が違います。'
        : count ? '予想した'+count+'か所すべて一致' : '予想はすべて空欄です。';
}

function updateTable() {
    activePath = canTrace() ? circuit.pathToOutput(view().output) : null;
    const route = byId('routeLabel');
    route.hidden = !activePath;
    route.textContent = activePath ? label(circuit.byId.get(view().output)) + 'への経路　×' : '';
    const missingPins = byId('missingPins');
    missingPins.replaceChildren();
    const inputs = byId('inputControls');
    inputs.replaceChildren();
    for (const gate of circuit.inputs) {
        const button = document.createElement('button');
        const bit = document.createElement('span');
        bit.textContent = gate.outputValue;
        button.append(label(gate),' ',bit);
        button.setAttribute('aria-pressed', String(Boolean(gate.outputValue)));
        button.onclick = () => {
            toggleInput(gate.id);
            byId('inputControls').children[circuit.inputs.findIndex(item => item.id === gate.id)]?.focus({preventScroll:true});
        };
        inputs.append(button);
    }
    const area = byId('truthTableContent');
    area.replaceChildren();
    const prediction = view().prediction;
    const editing = prediction?.editing;
    const reveal = showSignals && !editing;
    const source = reveal ? circuit.connections[observedIndex()]?.fromGateId : undefined;
    const compare = reveal ? reference : null;
    const rows = editing ? circuit.inputPatterns().map(inputs => ({inputs})) : circuit.truthTable(source);
    reviewPrediction(rows);
    updateWireWatch(editing ? [] : rows);
    const summary = byId('signalSummary');
    summary.hidden = !rows.length || !!editing;
    summary.replaceChildren();
    if (!rows.length || !circuit.complete) {
        const info = document.createElement('p');
        info.className = 'empty-state';
        if (!circuit.gates.length) info.textContent = '入力と出力をつなぐと、全パターンをここで確認できます。';
        else if (!circuit.complete) {
            const missing = [];
            if (!circuit.inputs.length) missing.push('入力を置いてください。');
            if (!circuit.outputs.length) missing.push('出力を置いてください。');
            const targets = circuit.gates.flatMap(g => circuit.sources.get(g.id)
                .flatMap((source,i) => source === null ? [pinName(g,i)] : []));
            if (targets.length) {
                missing.push('未接続　' + targets.join('、'));
                if (circuit.gates.some(g => g.type !== 'OUTPUT')) {
                    for (const gate of circuit.gates) circuit.sources.get(gate.id).forEach((source,i) => {
                        if (source !== null) return;
                        const button = document.createElement('button');
                        button.textContent = pinName(gate,i)+' をつなぐ';
                        button.onclick = e => openWires(startPin?.gate,gate,i,null,e.detail===0);
                        missingPins.append(button);
                    });
                }
            }
            info.textContent = missing.join(' ');
        }
        else if (!result.stable) info.textContent = '信号が安定しません。帰還する配線を確認してください。';
        else if (circuit.feedback && !signalsKnown()) info.textContent = '帰還する配線があり、信号が未確定です。入力を切り替えるか、戻る配線を確認してください。';
        else if (circuit.feedback) info.textContent = '帰還回路は前の状態にも依存するため、入力だけの真理値表は表示しません。';
        else info.textContent = '真理値表は入力が4個以下のときに表示します。';
        area.append(info);
        if (circuit.feedback) {
            const loop = document.createElement('p');
            loop.textContent = '帰還部分　' + circuit.loopGates.map(label).join('、');
            area.append(loop);
        }
        if (circuit.complete) {
            const values = document.createElement('p');
            values.textContent = circuit.outputs.map(g => label(g) + '　' + valueText(result.values.get(g.id))).join('　');
            area.append(values);
        }
        if (!rows.length) return;
    }
    const table = document.createElement('table');
    table.setAttribute('aria-label','現在の回路の真理値表');
    table.createCaption().textContent = editing ? '出力の予想' : canTrace()
        ? '行で入力、出力名で経路を選べます。' : '行を押すと、その入力を回路図に反映します。';
    const header = table.createTHead().insertRow();
    const headers = circuit.inputs.map(label);
    if (compare) headers.push('比較元');
    if (source) headers.push(label(circuit.byId.get(source)));
    headers.push(...circuit.outputs.map(label));
    for (const [column,title] of headers.entries()) {
        const th = document.createElement('th');
        th.scope = 'col';
        const output = circuit.outputs[column - (headers.length-circuit.outputs.length)];
        if (output && canTrace()) {
            const button = document.createElement('button');
            button.dataset.output = output.id;
            button.textContent = title;
            button.setAttribute('aria-label',title+'への経路');
            button.setAttribute('aria-pressed',String(view().output === output.id));
            th.classList.toggle('traced',view().output === output.id);
            button.onclick = event => {
                chooseOutput(output.id);
                if (event.detail === 0) area.querySelector('[data-output="'+output.id+'"]').focus({preventScroll:true});
                else if (window.matchMedia('(max-width: 959px)').matches) board.scrollIntoView({block:'start'});
            };
            th.append(button);
        } else th.textContent = title;
        header.append(th);
    }
    const body = table.createTBody();
    for (const [index, row] of rows.entries()) {
        const tr = body.insertRow();
        const current = row.inputs.every((v,i) => v === circuit.inputs[i].outputValue);
        if (current) tr.setAttribute('aria-current','true');
        if (current && !editing) {
            for (const [title, values] of [['現在の入力', row.inputs], ['最終出力', row.outputs]]) {
                const group = document.createElement('span');
                const bits = document.createElement('b');
                bits.textContent = values.map(valueText).join(', ');
                group.append(title, bits);
                summary.append(group);
            }
        }
        for (const input of row.inputs) tr.insertCell().textContent = input;
        if (compare) tr.insertCell().textContent = compare.rows[index].signal;
        if (source) {
            const cell = tr.insertCell();
            cell.className = 'observed';
            cell.textContent = row.signal;
            if (compare && row.signal !== compare.rows[index].signal) {
                cell.classList.add('different');
                cell.setAttribute('aria-label',row.signal + '、比較元と異なる');
            }
        }
        const pick = document.createElement('button');
        pick.type = 'button';
        pick.textContent = row.inputs[0];
        pick.setAttribute('aria-label','入力を ' + row.inputs.join('、') + ' にする');
        pick.setAttribute('aria-pressed', String(current));
        tr.cells[0].replaceChildren(pick);
        tr.onclick = event => {
            if (mode !== 'drag') setMode('drag');
            if (!current) {
                edit(data => {
                    data.gates.filter(g => g.type === 'INPUT').forEach((g,i) => g.outputValue = row.inputs[i]);
                });
            } else {
                pause();
                step = null;
                displayStep();
            }
            if (event.detail === 0) area.querySelectorAll('tbody td:first-child button')[index].focus({preventScroll:true});
            else if (window.matchMedia('(max-width: 959px)').matches) board.scrollIntoView({block:'start'});
        };
        circuit.outputs.forEach((gate,i) => {
            const cell = tr.insertCell();
            if (editing) {
                cell.append(guessButton(row.inputs,index,i));
                return;
            }
            cell.className = i ? 'output' : 'output first';
            if (activePath && gate.id === view().output) cell.classList.add('traced');
            const guess = prediction?.guesses[index][i];
            const output = row.outputs[i];
            if (guess != null) {
                const note = document.createElement('small');
                note.textContent = '予想'+guess;
                cell.append(note);
                cell.classList.toggle('mismatch', guess !== output);
                cell.setAttribute('aria-label','予想'+guess+'、実際'+output);
            }
            cell.append(String(valueText(output)));
        });
    }
    area.append(table);
    if (editing) return;
    const save = document.createElement('button');
    save.type = 'button';
    save.textContent = '真理値表をCSVで保存';
    save.onclick = () => {
        const header = [...headers];
        if (compare) header[circuit.inputs.length] = '比較元 ' + compare.name;
        if (source) header[circuit.inputs.length + Number(Boolean(compare))] = watchWire.selectedOptions[0].text;
        const prefix = header.splice(0,header.length-circuit.outputs.length);
        const cells = [[...prefix,...header.flatMap(h => prediction ? ['予想 '+h,h] : [h])]];
        rows.forEach((row,i) => {
            const fields = [...row.inputs];
            if (compare) fields.push(compare.rows[i].signal);
            if (source) fields.push(row.signal);
            row.outputs.forEach((bit,j) => {
                if (prediction) fields.push(prediction.guesses[i][j] ?? '');
                fields.push(bit);
            });
            cells.push(fields);
        });
        const csv = cells.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
        link.download = '真理値表.csv';
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),3000);
    };
    area.append(save);
}

function signalsKnown() {
    return ![...result.values.values()].includes(null);
}

function explain(gate, values) {
    const out = valueText(values.get(gate.id));
    const previous = result.steps[Math.max(0,step-1)].values;
    const sources = circuit.sources.get(gate.id);
    const inputs = sources.map(id => label(circuit.byId.get(id)) + '（' + valueText(previous.get(id)) + '）');
    const name = label(gate) + '　';
    if (gate.type === 'INPUT') return name + '→ ' + out;
    if (gate.type === 'OUTPUT') return name + inputs[0] + ' → ' + out;
    if (gate.type === 'NOT') return name + inputs[0] + ' を反転 → ' + out;
    const reason = gate.type === 'AND'
        ? (out === 1 ? '両方が1' : '0がある')
        : (out === 1 ? '1がある' : '両方が0');
    return name + inputs.join(' と ') + '　' + (out === '–' ? '未確定' : reason) + ' → ' + out;
}

function displayStep() {
    const active = step !== null;
    byId('simulationDetails').hidden = !active;
    byId('pace').hidden = !active;
    byId('simulate').hidden = active;
    byId('resetSim').hidden = !active;
    if (!active) {
        byId('currentStepInfo').textContent = '';
        byId('simulationSteps').replaceChildren();
    }
    if (active) {
        const target = activePath && circuit.byId.get(view().output);
        const last = target ? result.steps.findIndex(s => s.gates.includes(target)) : result.steps.length - 1;
        step = Math.min(step,last);
        if (step === last) pause();
        const focusedButton = document.activeElement;
        byId('stepBackward').disabled = step === 0;
        byId('stepForward').disabled = step === last;
        byId('autoStep').disabled = frame !== null || step === last;
        byId('pauseAuto').disabled = frame === null;
        const info = byId('currentStepInfo');
        info.textContent = (target ? label(target)+'\n' : '') + step + ' / ' + last;
        if (focusedButton.disabled && focusedButton.closest('.step-buttons')) {
            let focus = info;
            if (focusedButton.id === 'pauseAuto' && step < last) focus = byId('autoStep');
            if (focusedButton.id === 'autoStep' && frame !== null) focus = byId('pauseAuto');
            focus.focus({preventScroll:true});
        }
        const { values, gates } = result.steps[step];
        const details = byId('simulationSteps');
        details.replaceChildren();
        details.scrollTop = 0;
        for (const gate of gates) {
            if (activePath && !activePath.gates.has(gate.id)) continue;
            const line = document.createElement('div');
            line.textContent = explain(gate,values);
            if (gate === target && view().prediction) {
                const row = circuit.inputs.reduce((i,g) => 2*i + g.outputValue,0);
                const guess = view().prediction.guesses[row][circuit.outputs.indexOf(gate)];
                if (guess !== null) line.textContent += '（予想'+guess+'）';
            }
            details.append(line);
        }
    }
    draw();
}

function render() {
    const singleNot = view().lesson && circuit.gates.length === 3 && circuit.complete && circuit.gates.some(g => g.type === 'NOT'
        && circuit.sources.get(circuit.outputs[0].id)[0] === g.id);
    updateExample();
    byId('nextStep').hidden = !singleNot;
    byId('printCircuit').disabled = !circuit.gates.length;
    board.closest('.workbench').classList.toggle('empty',!circuit.gates.length);
    byId('gateCount').textContent = circuit.gates.length;
    byId('connectionCount').textContent = circuit.connections.length;
    byId('undo').disabled = undoStack.length === 0;
    byId('redo').disabled = redoStack.length === 0;
    byId('clearAll').disabled = circuit.gates.length === 0;
    byId('editWires').disabled = !circuit.gates.some(g => g.type !== 'INPUT') || !circuit.gates.some(g => g.type !== 'OUTPUT');
    byId('toggleSignalDisplay').disabled = !!view().prediction?.editing;
    byId('simulate').disabled = !!view().prediction?.editing || !circuit.complete || !result.stable || !signalsKnown();
    updateTable();
    resize();
    displayStep();
}

for (const button of document.querySelectorAll('[data-mode], [data-gate]')) {
    button.onclick = event => {
        if (button.dataset.gate && event.detail === 0) placeWithKeys(button.dataset.gate);
        else setMode(button.dataset.mode || button.dataset.gate);
    };
}
function startSimulation(automatic) {
    pause();
    if (mode !== 'drag') setMode('drag');
    step = 0;
    if (automatic) play();
    else displayStep();
    board.parentElement.scrollIntoView({block:'nearest'});
    byId('simulationDetails').scrollIntoView({block:'nearest'});
}
function returnToEditor() {
    setMode('drag');
    byId('dragMode').focus({preventScroll:true});
    document.querySelector('.toolbar').scrollIntoView({block:'nearest'});
}
byId('simulate').onclick = byId('restartSim').onclick = event => {
    startSimulation(true);
    if (event.detail === 0 && frame !== null) byId('pauseAuto').focus({preventScroll:true});
};
byId('stepForward').onclick = () => { pause(); step++; displayStep(); };
byId('stepBackward').onclick = () => { pause(); step--; displayStep(); };
byId('resetSim').onclick = returnToEditor;
byId('autoStep').onclick = play;
byId('pauseAuto').onclick = pausePlayback;
byId('toggleSignalDisplay').onclick = event => {
    showSignals = !showSignals;
    event.currentTarget.textContent = showSignals ? '信号値を隠す' : '信号値を表示';
    event.currentTarget.setAttribute('aria-pressed',String(showSignals));
    updateTable();
    displayStep();
};

function replaceCircuit(next) {
    fitToBoard = true;
    commit(next);
    setMode('drag');
    board.scrollTo(0,0);
}
byId('clearAll').onclick = () => {
    if (confirm('部品と配線をすべて削除しますか？')) replaceCircuit(new Circuit(empty()));
};
function restoreHistory(source, destination) {
    if (!source.length) return;
    destination.push(historyEntry());
    commit(source.pop(), {remember:false});
    setMode('drag');
}
byId('undo').onclick = () => restoreHistory(undoStack, redoStack);
byId('redo').onclick = () => restoreHistory(redoStack, undoStack);
byId('templateSelect').onchange = event => { byId('loadTemplate').disabled = !event.target.value; };
byId('tryNot').onclick = () => {
    if (circuit.gates.length) return;
    byId('templateSelect').value = 'first_not';
    byId('loadTemplate').disabled = false;
    const next = new Circuit(circuitTemplates.first_not);
    next.inputs[0].outputValue = exampleInput;
    view(next).lesson = true;
    replaceCircuit(next);
    byId('inputControls').firstElementChild.focus({preventScroll:true});
};
byId('tryDoubleNot').onclick = () => {
    const data = structuredClone(circuitTemplates.double_not);
    data.gates[0].outputValue = circuit.inputs[0].outputValue;
    byId('templateSelect').value = 'double_not';
    byId('loadTemplate').disabled = false;
    replaceCircuit(new Circuit(data));
    notice(data.description);
};
byId('loadTemplate').onclick = () => {
    const template = circuitTemplates[byId('templateSelect').value];
    if (!template || (circuit.gates.length && !confirm('現在の回路を「' + template.name + '」に置き換えますか？'))) return;
    const next = new Circuit(template);
    view(next).lesson = template === circuitTemplates.first_not;
    if (showSignals && reference && next.inputs.length === reference.inputs && next.outputs.length === reference.outputs
        && !next.feedback) {
        next.inputs.forEach((gate,i) => gate.outputValue = circuit.inputs[i].outputValue);
    }
    replaceCircuit(next);
    notice(template.name + '　' + template.description);
};
byId('saveCircuit').onclick = () => {
    const snapshot = snapshotForSave(true);
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type:'application/json' });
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
            const data = JSON.parse(await file.text());
            const next = restoreCircuit(data,true);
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
    hideExample = true;
    updateExample();
    draw();
    try { localStorage.setItem('hideQuickStart','true'); } catch { /* セッション内のみ */ }
};
byId('showHelp').onclick = () => {
    pausePlayback();
    byId('helpModal').showModal();
};
byId('closeHelp').onclick = () => byId('helpModal').close();
byId('toggleEducationPanel').onclick = event => {
    const panel = byId('educationContent');
    panel.hidden = !panel.hidden;
    event.currentTarget.setAttribute('aria-expanded',String(!panel.hidden));
    if (!panel.hidden) {
        pausePlayback();
        panel.parentElement.scrollIntoView({block:'start'});
    }
};

document.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const key = event.key.toLowerCase();
    if (key === 'escape' && step !== null) return returnToEditor();
    if (event.target.closest('input,select,textarea')) return;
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

try {
    hideExample = localStorage.getItem('hideQuickStart') === 'true';
    const saved = localStorage.getItem(storageKey);
    if (saved) {
        circuit = restoreCircuit(JSON.parse(saved));
        result = circuit.evaluate();
    }
} catch {
    byId('storageNotice').classList.add('warning');
    byId('storageNotice').textContent = '自動保存データを読み込めません。';
}
setMode('drag');
new ResizeObserver(resize).observe(board);
window.addEventListener('dit-theme-change',draw);
render();
