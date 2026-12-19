'use strict';
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const temp = require('node:os').tmpdir();

async function verifyDoor(page) {
  return page.evaluate(async () => {
    const { Raycaster, Vector3 } = await import('three');
    const { stage } = PK.game;
    const door = stage.scene.getObjectByName('VipDoor');
    const structure = stage.scene.getObjectByName('Backdrop');
    stage.scene.updateMatrixWorld(true);
    const ray = new Raycaster();
    ray.far = .55;
    const gaps = [];
    const sample = (x,y,skew) => {
      const start = structure.localToWorld(new Vector3(x-.20*skew,y,-3.38));
      ray.set(start,new Vector3(skew,0,1).normalize());
      if (!ray.intersectObjects([structure,door],true).length) gaps.push([x,y,skew]);
    };
    for (const skew of [-1,0,1]) {
      for (const x of [1.352,1.354,1.358,1.87,2.382,2.386,2.388]) {
        for (const y of [.029,.031,.04,.5,1,2.21,2.234]) sample(x,y,skew);
      }
    }
    return gaps;
  });
}

(async () => {
  const browser = await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:900}});
    const shot = async name => {
      await page.waitForTimeout(350);
      await page.screenshot({path:path.join(temp,'club-'+name+'.png')});
    };
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname,'..','index.html')).href+'?speed=6');
    await page.waitForSelector('#loading.hidden',{state:'attached',timeout:22000});
    await shot('home');
    await page.click('#music-toggle');
    await page.waitForFunction(()=>!PK.game.lounge.audio.track.paused);
    await page.click('#music-next');
    await page.waitForFunction(()=>PK.game.lounge.audio.song===1 && !PK.game.lounge.audio.track.paused);
    await page.evaluate(()=>PK.game.showRoom('guests'));
    await page.waitForFunction(()=>!PK.game.stage.fly);
    await shot('sofa');
    await page.click('#btn-bar');
    await shot('menu');
    await page.click('#lounge-close');
    await page.evaluate(()=>{
      const g=PK.game, init=g.newEngine.bind(g);
      g.newEngine=()=>{init();g.engine.button=5;};
      const start=PK.PokerEngine.prototype.startHand;
      PK.PokerEngine.prototype.startHand=function(seed,deck){
        if (deck) return start.call(this,seed,deck);
        const first = [4,48,9,11,15,21,16,25,27,49,44,35,38,40,1,6,2,19,20,46,33];
        return start.call(this,seed,first.concat(Array.from(PK.makeDeck()).filter(c=>!first.includes(c))));
      };
      PK.aiDecide=(e,s)=>({type:e.legalActions(s).call?'call':'check'});
    });
    await page.click('#btn-table');
    await page.getByLabel('总人数').selectOption('8');
    await page.locator('#lounge [name=room]').selectOption('vip');
    await page.locator('#lounge [name=coach]').selectOption('live');
    await shot('book');
    await page.click('button[type=submit]');
    await page.waitForSelector('#actions:not(.hidden)');
    await shot('table');
    const gaps=await verifyDoor(page);
    console.log('Door sightlines through jamb or frame',gaps.length, gaps.slice(0,3));
    assert.deepEqual(gaps,[]);
    await page.setViewportSize({width:1280,height:720});
    await shot('compact');
    await page.setViewportSize({width:1440,height:900});
    await page.evaluate(()=>PK.game.showTableCamera('opposite'));
    await page.waitForFunction(()=>!PK.game.stage.fly);
    await shot('door');
    await page.evaluate(()=>PK.game.showTableCamera('player'));
    await page.waitForFunction(()=>!PK.game.stage.fly);
    const to = await page.evaluate(()=>PK.coachAdvice(PK.readDecision(PK.game.engine,0)).raiseTo);
    await page.click('.use-size');
    assert.deepEqual(await page.evaluate(()=>[PK.game.hud.range.value,PK.game.engine.toAct]),[to,0]);
    await page.click('#act-raise');
    for(let i=0;i<3;i++){
      await page.waitForSelector('#act-check:visible');
      await page.click('#act-check');
    }
    await page.waitForSelector('#res-ledger:visible');
    await shot('result');
    await page.click('#res-ledger');
    assert.equal(await page.locator('.ledger-line').count(),1);
    await shot('ledger');
    await page.click('.ledger-line button');
    const review = page.getByLabel('复盘选择决定');
    await review.selectOption({index:0});
    assert.match(await page.locator('.review-choice').innerText(),/加注/);
    await shot('review');
    assert.equal(await page.evaluate(()=>PK.game.records.length),1);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
