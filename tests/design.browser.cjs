// 入力から出力をたどる実操作。Playwrightのブラウザは一度に1個だけ起動する。
const {test} = require('node:test');
const assert = require('node:assert/strict');
const engine = process.env.BROWSER || 'chromium';
let browser;
test.before(async () => {browser = await require('playwright')[engine].launch();});
test.after(async () => browser?.close());

async function start(t, width) {
    const p = await browser.newPage({viewport:{width,height:844},hasTouch:width<600});
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    t.after(async () => {await p.close(); assert.deepEqual(errors,[]);});
    await p.goto(process.env.LESSON_URL || 'http://127.0.0.1:19043/');
    return p;
}

for (const width of [390,320]) {
    test('例を動かしても保存・編集履歴を汚さずに開始し、再開時に例を重ねない '+width,async t=>{
        const p = await start(t,width);
        assert.ok(await p.isVisible('#previewSwitch'));
        const board = await p.locator('#canvas').boundingBox();
        assert.ok(board.y+board.height<=844);
        await p.tap('#previewSwitch');
        assert.equal(await p.innerText('#exampleOutput'),'0');
        assert.equal(await p.innerText('#gateCount'),'0');
        assert.equal(await p.isDisabled('#undo'),true);
        assert.equal(await p.evaluate(()=>localStorage.getItem('logic-circuit.v1')),null);
        await p.tap('#tryNot');
        assert.equal(await p.innerText('#truthTableContent tr[aria-current]'),'1\t0');
        await p.reload();
        assert.equal(await p.isVisible('#previewSwitch'),false);
        assert.equal(await p.innerText('#truthTableContent tr[aria-current]'),'1\t0');
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    });
}

test('接続中の入力変更後も選択と案内が一致し、未接続の指定から同じピンを直せる',async t=>{
    const p = await start(t,1280);
    await p.selectOption('#templateSelect','half_adder');
    await p.click('#loadTemplate');
    await p.click('#editWires');
    await p.selectOption('#wireTarget',{label:'AND1・上'});
    await p.click('#removeWire');
    await p.click('#connectMode');
    await p.locator('#canvas').click({position:{x:130,y:145}});
    await p.locator('#inputControls button').first().click();
    assert.doesNotMatch(await p.innerText('#modeIndicator'),/入力1から/);
    assert.equal(await p.isVisible('#truthTableContent table'),false);
    await p.locator('#missingPins button').first().press('Enter');
    assert.equal(await p.inputValue('#wireTarget'),'3:0');
    await p.keyboard.press('Escape');
    assert.equal(await p.innerText('#connectionCount'),'8');
    await p.click('#missingPins button');
    await p.selectOption('#wireSource',{label:'入力1'});
    await p.click('#applyWire');
    assert.equal(await p.innerText('#connectionCount'),'9');
    assert.ok(!await p.isVisible('#missingPins button'));
});

for (const width of [1280,390,320]) {
    test('表の出力から経路を切り替え、未接続と予想中に選択を残さない '+width,async t=>{
        const p = await start(t,width);
        await p.selectOption('#templateSelect','half_adder');
        await p.click('#loadTemplate');
        const table = p.locator('#truthTableContent');
        const output = table.locator('th button');
        assert.equal(await output.count(),2);
        await output.nth(1).press('Enter');
        assert.equal(await output.nth(1).getAttribute('aria-pressed'),'true');
        assert.match(await p.innerText('#routeLabel'),/出力2/);
        assert.equal(await p.isDisabled('#redo'),true);
        await table.locator('tbody tr').last().click();
        assert.equal(await p.innerText('tr[aria-current]'),'1\t1\t0\t1');
        assert.equal(await table.locator('.traced').count(),5);
        await output.first().click();
        assert.match(await p.innerText('#routeLabel'),/出力1/);
        await p.click('#predict');
        assert.equal(await output.count(),0);
        assert.equal(await p.isVisible('#routeLabel'),false);
        await p.click('#endPrediction');
        await p.click('#editWires');
        await p.selectOption('#wireTarget',{label:'出力1'});
        await p.click('#removeWire');
        assert.equal(await p.isVisible('#routeLabel'),false);
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    });
}

async function openExample(p, name) {
    await p.selectOption('#templateSelect',name);
    await p.click('#loadTemplate');
}

async function saveFile(p) {
    const download = p.waitForEvent('download');
    await p.click('#saveCircuit');
    const file = await (await download).path();
    return JSON.parse(await require('node:fs/promises').readFile(file,'utf8'));
}

async function openFile(p,data) {
    const chooser = p.waitForEvent('filechooser');
    await p.click('#loadCircuit');
    await (await chooser).setFiles({name:'demo.json',mimeType:'application/json',
        buffer:Buffer.from(JSON.stringify(data))});
    await p.locator('#truthTableContent table').waitFor();
}

test('NOTの体験を再開し、入力を保ったまま二段に進める',async t=>{
    const p = await start(t,320);
    await p.tap('#previewSwitch');
    await p.tap('#tryNot');
    await p.reload();
    assert.ok(await p.isVisible('#tryDoubleNot'));
    await p.tap('#tryDoubleNot');
    assert.equal(await p.innerText('tr[aria-current]'),'1\t1');
    await p.tap('#editWires');
    await p.selectOption('#wireTarget',{label:'NOT2'});
    await p.tap('#removeWire');
    assert.equal(await p.locator('#truthTableContent tbody tr').count(),0);
    await p.tap('#undo');
    assert.equal(await p.innerText('tr[aria-current]'),'1\t1');
    await p.tap('#undo');
    assert.ok(await p.isVisible('#tryDoubleNot'));
});

test('予想と違う出力を追うと、図と表と段階説明が同じ枝に切り替わる',async t=>{
    const p = await start(t,1280);
    await openExample(p,'half_adder');
    const headers = p.locator('#truthTableContent th button');
    await headers.first().click();
    await p.click('#predict');
    await p.locator('.guess').last().press('0');
    await p.click('#predict');
    await p.locator('#traceDifference').press('Enter');
    assert.ok(await p.isDisabled('#pauseAuto'));
    const forward = await p.locator('#stepForward').boundingBox();
    assert.ok(forward.y >= 0 && forward.y + forward.height <= p.viewportSize().height);
    assert.equal(await headers.last().getAttribute('aria-pressed'),'true');
    assert.equal(await p.inputValue('#watchWire'),'');
    assert.equal(await p.locator('td.mismatch.traced').count(),1);
    await p.keyboard.press('Enter');
    assert.match(await p.innerText('#simulationSteps'),/AND1/);
    assert.doesNotMatch(await p.innerText('#simulationSteps'),/OR/);
    await p.keyboard.press('Enter');
    assert.match(await p.innerText('#simulationSteps'),/出力2.*AND1.*→ 1/);
    assert.doesNotMatch(await p.innerText('#simulationSteps'),/NOT/);
    assert.ok(await p.isDisabled('#stepForward'));
    assert.ok(await p.locator('#currentStepInfo').evaluate(e=>e===document.activeElement));
    assert.match(await p.innerText('#simulationSteps'),/予想0/);
    await headers.first().click();
    assert.ok(await p.isEnabled('#stepForward'));
    assert.match(await p.innerText('#simulationSteps'),/NOT/);
    await p.click('#stepForward');
    await p.click('#stepForward');
    await headers.last().click();
    assert.match(await p.innerText('#currentStepInfo'),/2 *\/ *2/);
    await p.selectOption('#watchWire',{label:'1段目　AND1 → 出力2'});
    assert.match(await p.innerText('#currentStepInfo'),/2 *\/ *4/);
    assert.ok(!await p.isVisible('#routeLabel'));
});

test('明示保存で経路・予想・空欄を引き継ぎ、実測は読込後の配線から求める',async t=>{
    const p = await start(t,390);
    p.on('dialog',d=>d.accept());
    await openExample(p,'half_adder');
    await p.tap('#truthTableContent tbody tr:last-child button');
    await p.tap('#truthTableContent th:last-child button');
    await p.tap('#predict');
    await p.locator('.guess').last().tap();
    const draft = await saveFile(p);
    await p.tap('#predict');
    const checked = await saveFile(p);
    await p.tap('#clearAll');
    await openFile(p,checked);
    assert.match(await p.innerText('#routeLabel'),/出力2/);
    assert.equal(await p.locator('.mismatch.traced').textContent(),'予想01');
    assert.equal(await p.locator('td small').count(),1);
    await p.tap('#editWires');
    await p.selectOption('#wireTarget',{label:'出力2'});
    await p.selectOption('#wireSource',{label:'NOT'});
    await p.tap('#applyWire');
    assert.match(await p.innerText('#predictionResult'),/1か所すべて一致/);
    await p.tap('#undo');
    assert.equal(await p.locator('.mismatch.traced').count(),1);
    await p.reload();
    assert.ok(!await p.isVisible('#prediction'));
    assert.ok(!await p.isVisible('#routeLabel'));
    await p.tap('#clearAll');
    await openFile(p,draft);
    assert.equal(await p.locator('.guess').last().textContent(),'0');
    assert.equal(await p.locator('.guess').first().textContent(),'–');
    assert.ok(!await p.isVisible('#signalSummary'));
    await p.tap('#predict');
    assert.match(await p.innerText('#routeLabel'),/出力2/);
    await p.tap('#clearAll');
    checked.prediction.guesses[3][1] = '0';
    checked.output = 1; // 入力ピンのID
    await openFile(p,checked);
    assert.ok(!await p.isVisible('#prediction'));
    assert.ok(!await p.isVisible('#routeLabel'));
    assert.equal(await p.innerText('tr[aria-current]'),'1\t1\t0\t1');
});

test('画面を狭めても「テンプレート」の名前を保ち、Tabで選択欄へ移れる',async t=>{
    const p = await start(t,1280);
    const picker = p.getByRole('combobox',{name:'テンプレート',exact:true});
    const tab = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
    for (const width of [1280,390,320]) {
        await p.setViewportSize({width,height:844});
        assert.equal(await picker.count(),1);
        assert.ok(await p.isVisible('label[for=templateSelect]'));
        assert.equal(await p.getByRole('combobox',{name:'',exact:true}).count(),0);
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    }
    for (let n=0;n<8&&!await p.locator('#templateSelect:focus').count();n++) await p.keyboard.press(tab);
    assert.ok(await picker.evaluate(el=>el === document.activeElement));
    const rect = await picker.boundingBox();
    assert.ok(rect.y >= 0 && rect.y + rect.height <= 844 && rect.height >= 44);
});

async function timedExample(t, width, name) {
    const p = await start(t,width);
    await p.clock.install({time:new Date('2026-01-01T00:00:00Z')});
    await p.reload();
    await openExample(p,name);
    await p.clock.pauseAt(new Date('2026-01-01T01:00:00Z'));
    return p;
}

test('信号の移動を途中で止め、同じ位置からNOT二段を最後まで追える',async t=>{
    const p = await timedExample(t,390,'double_not');
    await p.tap('#simulate');
    assert.ok(await p.isEnabled('#pauseAuto'));
    const bits = p.locator('#signalFlow text');
    const spot = () => bits.first().evaluate(e=>e.getBoundingClientRect().x);
    await p.clock.runFor(420);
    assert.deepEqual(await bits.allTextContents(),['0']);
    const x = await spot();
    await p.clock.runFor(480);
    assert.ok(await spot() > x);
    assert.equal(await p.innerText('#currentStepInfo'),'0 / 3');
    await p.tap('#pauseAuto');
    const frozen = await spot();
    await p.clock.runFor(2000);
    assert.equal(await spot(),frozen);
    await p.tap('#autoStep');
    await p.clock.runFor(760);
    assert.match(await p.innerText('#simulationSteps'),/NOT1.*反転 → 1/);
    assert.deepEqual(await bits.allTextContents(),['1']);
    await p.clock.runFor(1600);
    assert.match(await p.innerText('#simulationSteps'),/NOT2.*反転 → 0/);
    await p.clock.runFor(1600);
    assert.match(await p.innerText('#simulationSteps'),/出力1.*→ 0/);
    assert.equal(await bits.count(),0);
    assert.ok(await p.isDisabled('#pauseAuto'));
    assert.ok(await p.isDisabled('#stepForward'));
});

test('選択した経路だけを動かし、速度変更・手動操作・再編集で前の信号が残らない',async t=>{
    const p = await timedExample(t,1280,'half_adder');
    await p.click('#truthTableContent tbody tr:last-child button');
    await p.click('#truthTableContent th:last-child button');
    await p.click('#simulate');
    assert.ok(await p.isEnabled('#pauseAuto'));
    const bits = p.locator('#signalFlow text');
    await p.clock.runFor(800);
    assert.deepEqual(await bits.allTextContents(),['1','1']);
    await p.getByRole('combobox',{name:'1段の時間'}).selectOption('2500');
    await p.clock.runFor(1100);
    assert.match(await p.innerText('#currentStepInfo'),/0 \/ 2/);
    await p.clock.runFor(250);
    assert.deepEqual(await bits.allTextContents(),['1']);
    assert.match(await p.innerText('#simulationSteps'),/AND1.*→ 1/);
    await p.click('#stepBackward');
    assert.equal(await bits.count(),0);
    await p.clock.runFor(3000);
    assert.match(await p.innerText('#currentStepInfo'),/0 \/ 2/);
    await p.click('#autoStep');
    await p.clock.runFor(5200);
    assert.match(await p.innerText('#simulationSteps'),/出力2.*→ 1/);
    assert.equal(await bits.count(),0);
    await p.click('#restartSim');
    await p.clock.runFor(450);
    await p.click('#inputControls button');
    await p.clock.runFor(4000);
    assert.ok(!await p.isVisible('#simulationDetails'));
    assert.equal(await bits.count(),0);
    assert.equal(await p.innerText('tr[aria-current]'),'0\t1\t1\t0');
});

test('動きを減らす設定では数字を移動させず、段階表示と停止は使える',async t=>{
    const p = await timedExample(t,320,'first_not');
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.tap('#simulate');
    await p.clock.runFor(800);
    assert.equal(await p.locator('#signalFlow path').count(),0);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320);
    const pace = await p.locator('#stepDuration').boundingBox();
    assert.ok(pace.height >= 44);
    assert.equal(pace.y,(await p.locator('#resetSim').boundingBox()).y);
    await p.clock.runFor(900);
    assert.match(await p.innerText('#simulationSteps'),/反転 → 1/);
    await p.tap('#resetSim');
    await p.clock.runFor(2500);
    assert.ok(!await p.isVisible('#simulationDetails'));
});

test('再生中も停止後も回路を読み直さず編集に戻り、選択と履歴を保つ',async t=>{
    const p = await timedExample(t,390,'half_adder');
    await p.tap('#truthTableContent tbody tr:last-child button');
    await p.tap('#truthTableContent th:last-child button');
    const saved = () => p.evaluate(()=>localStorage.getItem('logic-circuit.v1'));
    const previous = await saved();
    await p.tap('#simulate');
    await p.clock.runFor(560);
    const back = p.getByRole('button',{name:'編集に戻る'});
    assert.equal(await back.count(),1);
    await back.tap();
    await p.clock.runFor(3500);
    assert.ok(!await p.isVisible('#simulationDetails'));
    assert.ok(await p.isVisible('#simulate'));
    assert.equal(await p.locator('#signalFlow path').count(),0);
    const toolbar = await p.locator('.toolbar').boundingBox();
    assert.ok(0 <= toolbar.y && toolbar.y+toolbar.height <= 844);
    await p.locator('#simulate').press('Enter');
    await p.keyboard.press('Enter'); // 一時停止
    assert.ok(await p.isEnabled('#autoStep'));
    await p.keyboard.press('Escape');
    assert.ok(!await p.isVisible('#simulationDetails'));
    assert.ok(await p.locator('#dragMode:focus').count());
    await p.tap('#simulate');
    await p.tap('#connectMode');
    assert.ok(!await p.isVisible('#simulationDetails'));
    assert.equal(await p.getAttribute('#connectMode','aria-pressed'),'true');
    assert.equal(await saved(),previous);
    assert.match(await p.innerText('#routeLabel'),/出力2/);
    await p.tap('#undo');
    assert.equal(await p.innerText('tr[aria-current]'),'0\t0\t0\t0');
});

test('ガイドの強調は出力1の行と一致し、NOTの文字は三角の内側に収まる',async t=>{
    const p = await start(t,320);
    await p.emulateMedia({colorScheme:'dark'});
    await p.tap('#toggleEducationPanel');
    const tables = await p.locator('.truth-table').evaluateAll(tables=>tables.map(table=>
        [...table.tBodies[0].rows].map(row=>[row.textContent,row.lastElementChild.classList.contains('one')])));
    const expected = [['000','010','100','111'],['000','011','101','111'],['01','10']];
    assert.deepEqual(tables,expected.map(rows=>rows.map(row=>[row,row.endsWith('1')])));
    assert.ok(await p.locator('.gate-guide.not svg').first().evaluate(svg=>{
        const box = svg.querySelector('text:last-child').getBBox();
        const path = svg.querySelector('path.gate');
        return [box.x,box.x+box.width].every(x=>[box.y,box.y+box.height].every(y=>
            path.isPointInFill(new DOMPoint(x,y))));
    }));
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320);
});

for (const width of [1280,390,320]) {
    test('共通ヘッダーから明暗を切り替えても回路と表を保ち、印刷に操作を出さない '+width,async t=>{
        const p = await start(t,width);
        await p.emulateMedia({colorScheme:'light'});
        await p.reload();
        const toggle = p.getByRole('button',{name:'ダークモード'});
        assert.equal(await toggle.count(),1);
        assert.equal(await p.locator('[data-dit-logo]').count(),1);
        assert.equal(await p.getAttribute('header [data-dit-logo] img','alt'),'Dit-Lab.');
        for (const tag of ['header','footer']) {
            const credit = p.locator(tag+' a[data-dit-credit="'+tag+'"]');
            assert.equal(await credit.innerText(),'Created by Dit-Lab,(Daiki ITO)');
            assert.equal(await credit.getAttribute('href'),'https://dit-lab.jp/profile/');
        }
        const logo = await p.locator('[data-dit-logo]').boundingBox();
        const title = await p.locator('h1').boundingBox();
        const credit = await p.locator('header [data-dit-credit]').boundingBox();
        const button = await toggle.boundingBox();
        assert.ok(logo.x+logo.width<=title.x && title.y+title.height<=credit.y+1);
        assert.ok(credit.x+credit.width<=button.x && button.x+button.width<=width);
        assert.equal(button.width,44);
        assert.equal(button.height,44);
        assert.equal(await toggle.getAttribute('aria-pressed'),'false');
        await openExample(p,'half_adder');
        await p.locator('#truthTableContent tbody tr').last().click();
        await p.locator('#truthTableContent th button').last().click();
        await p.evaluate(()=>{ window.lightBoard=document.querySelector('#canvas').toDataURL(); });
        if (width===1280) await toggle.press('Space');
        else await toggle.tap();
        assert.equal(await toggle.getAttribute('aria-pressed'),'true');
        assert.equal(await p.evaluate(()=>localStorage.getItem('dit-lab-theme')),'dark');
        assert.ok(await p.evaluate(()=>document.querySelector('#canvas').toDataURL()!==window.lightBoard));
        assert.equal(await p.innerText('tr[aria-current]'),'1\t1\t0\t1');
        assert.equal(await p.locator('#truthTableContent .traced').count(),5);
        await p.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
        await p.emulateMedia({media:'print'});
        assert.equal(await p.locator('header a:visible, header button:visible, footer:visible').count(),0);
        assert.equal(await p.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),'light');
        assert.match(await p.innerText('#printWire'),/出力2/);
        await p.emulateMedia({media:'screen'});
        await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
        await p.reload();
        assert.equal(await toggle.getAttribute('aria-pressed'),'true');
        assert.equal(await p.innerText('tr[aria-current]'),'1\t1\t0\t1');
        await toggle.press('Enter');
        await p.emulateMedia({colorScheme:'dark'});
        await p.reload();
        assert.equal(await p.getAttribute('html','data-theme'),'light');
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    });
}

test('保存を拒否した端末でもOSの明暗に従い、表示を選び直して編集できる',async t=>{
    const p = await start(t,320);
    await p.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('blocked','SecurityError');}}));
    await p.emulateMedia({colorScheme:'dark'});
    await p.reload();
    assert.equal(await p.getAttribute('html','data-theme'),'dark');
    await p.emulateMedia({colorScheme:'light'});
    await p.waitForSelector('html[data-theme=light]');
    await p.tap('[data-dit-theme-toggle]');
    await p.tap('#tryNot');
    assert.equal(await p.getAttribute('html','data-theme'),'dark');
    assert.equal(await p.innerText('tr[aria-current]'),'0\t1');
    assert.ok(await p.isVisible('#storageNotice.warning'));
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320);
    await p.reload();
    assert.equal(await p.getAttribute('html','data-theme'),'light');
});

test('使い方の末尾でも閉じられ、配線上の同じ位置から再開できる',async t=>{
    const p = await timedExample(t,390,'double_not');
    await p.tap('#simulate');
    await p.clock.runFor(600);
    const position = ()=>p.locator('#signalFlow g[transform]').first().getAttribute('transform');
    const before = await position();
    assert.ok(before);
    await p.tap('#showHelp');
    await p.clock.runFor(3000);
    assert.ok(await p.isEnabled('#autoStep'));
    await p.locator('#helpModal').evaluate(e=>e.scrollTop=e.scrollHeight);
    const close = await p.locator('#closeHelp').boundingBox();
    assert.ok(close.y>=0 && close.y+close.height<=844);
    await p.tap('#closeHelp');
    assert.equal(await position(),before);
    await p.tap('#autoStep');
    await p.clock.runFor(1100);
    assert.match(await p.innerText('#currentStepInfo'),/1 \/ 3/);
    await p.keyboard.press('Escape');
    assert.ok(await p.isVisible('#simulate'));
});
