const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const {once} = require('node:events');
const site = 'https://punjab-university-gpa-cgpa-calculator.nimradev.site/';
const files = fs.readdirSync('.').filter(f=>/\.(html|css|js|png|jpg|ico|xml|json|txt|svg)$/.test(f));
const types = {html:'text/html',js:'text/javascript',css:'text/css',jpg:'image/jpeg',png:'image/png',xml:'application/xml'};
const server = http.createServer((req,res)=>{
  const name = new URL(req.url,site).pathname.slice(1) || 'index.html';
  if (!files.includes(name)) return res.writeHead(404).end();
  res.setHeader('Content-Type',types[name.split('.').pop()]||'application/octet-stream');
  res.end(fs.readFileSync(name));
});

async function test(){
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = process.env.LIVE ? site : 'http://127.0.0.1:'+server.address().port+'/';
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage();
    await page.addInitScript(() => { window.print = () => {}; });
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',r=>r.request().url().startsWith(origin) ? r.continue():r.abort());
    page.setDefaultTimeout(6500);
    if (process.env.LIVE) page.setDefaultNavigationTimeout(30000);
    const urls=[...fs.readFileSync('sitemap.xml','utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
    const titles=new Set(),descs=new Set();
    for(const width of [390,1366,320]){
      await page.setViewportSize({width,height:850});
      for(const url of urls){
        const response=await page.goto(url.replace(site,origin));
        assert.equal(response.status(),200,url);
        assert.equal(await page.locator('h1').count(),1,url);
        assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),url);
        assert(!/noindex/i.test(response.headers()['x-robots-tag']||''));
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),url+' overflow '+width);
        const ads = page.locator('ins.adsbygoogle');
        const monetized = [site,site+'pu-grading-scale.html',site+'target-cgpa-calculator.html'].includes(url);
        assert.equal(await ads.count(),monetized ? 1 : 0, url);
        if (monetized) {
          assert.equal(await page.locator('aside.public-ad a,aside.public-ad button,aside.public-ad input').count(),0);
          assert.equal(await page.locator('aside.public-ad > span').textContent(),'Advertisements');
        }
        if (url!==site+'method.html') assert(await page.locator('a[href="method.html"]').count()>0);
        if(width===390){
          titles.add(await page.title());
          descs.add(await page.locator('meta[name=description]').getAttribute('content'));
          for(const schema of await page.locator('script[type="application/ld+json"]').allTextContents()) JSON.parse(schema);
          for(const href of await page.locator('a[href]').evaluateAll(links=>links.map(a=>a.href))){
            if(href.startsWith(origin)) assert(urls.includes(href.split('#')[0].replace(origin,site)),href);
          }
        }
      }
      await page.goto(origin);
      if(fs.existsSync('.seo-audit'))await page.screenshot({path:'.seo-audit/home'+width+'.jpg',quality:75});
      assert.equal(await page.locator('.sem-pill-btn').count(),8);
      assert(await page.locator('#btnPrintReport i').evaluate(el=>getComputedStyle(el).maskImage.startsWith('url(')));
      assert(await page.locator('[data-sem="8"]').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
      const score=async(gpa,cgpa)=>{
        assert.equal(await page.innerText('#heroSemGPA'),gpa);
        assert.equal(await page.innerText('#displayCGPA'),cgpa);
      };
      await page.locator('.input-marks').first().fill('82');
      await page.locator('.select-credits').nth(1).selectOption('1');
      await page.locator('.input-marks').nth(1).fill('74.5');
      await score('3.60','3.60');
      await page.selectOption('#compare-grade','A');
      assert.match(await page.innerText('#compare-result'),/GPA 3.60 → 3.83/);
      await page.selectOption('#compare-course','1-2');
      assert.match(await page.innerText('#compare-result'),/3.77/);
      await score('3.60','3.60');
      await page.click('[data-sem="2"]');
      await page.locator('.input-marks').first().fill('85');
      await score('4.00','3.77');
      await page.selectOption('#compare-grade','B');
      assert.match(await page.innerText('#compare-result'),/CGPA 3.77 → 3.34/);
      await page.click('#navSemesters');
      await page.locator('label[title="Include Semester 2 in CGPA"] .toggle-slider').click();
      await page.click('#navCalculator');
      assert.match(await page.innerText('#compare-math'),/excluded/);
      await score('4.00','3.60');
      await page.click('#navSemesters');
      await page.locator('label[title="Include Semester 2 in CGPA"] .toggle-slider').click();
      await page.click('#navCalculator');
      await page.reload();
      await score('4.00','3.77');
      await page.click('#btnResetAll');
      await page.click('#btnConfirmAccept');
      await score('0.00','0.00');
      await page.locator('.btn-mode-pill').first().click();
      await page.locator('.select-grade').first().selectOption('A');
      assert.equal(await page.innerText('#heroSemOPM'),'OPM —');
      await score('4.00','4.00');
      await page.selectOption('#compare-grade','F');
      await page.click('#btnPrintReport');
      const print = page.locator('#printTranscript');
      assert.match(await print.textContent(),/UNOFFICIAL GPA ESTIMATE/);
      assert.match(await print.textContent(),/CGPA: 4.00/);
      assert.equal(await print.locator('tbody tr td').nth(2).textContent(),'—');
      console.log('PASS ad placement, preview, exclusions and unofficial grade-only report');
      await page.click('#btnResetAll');
      await page.click('#btnConfirmAccept');
      await score('0.00','0.00');
      await Promise.all([page.waitForURL(origin+'required-grade-calculator.html',{waitUntil:'domcontentloaded'}), page.click('.study-tools a[href="required-grade-calculator.html"]')]);
      const result=()=>page.innerText('#plan-result');
      assert.match(await result(),/A-.*80/);
      await page.fill('#remaining','1');
      assert.match(await result(),/above/);
      await page.fill('#remaining','0');
      assert.match(await result(),/whole/);
      await page.fill('#remaining','3');
      await page.fill('#goal','3.20');
      assert.match(await result(),/^A · 85/);
      await page.goto(origin+'target-cgpa-calculator.html');
      assert.match(await result(),/3.80/);
      console.log('PASS',width,'px, SEO, marks, credits, rounding, GPA, CGPA, reload, reset and planners');
    }
    assert.equal(titles.size,urls.length);
    assert.equal(descs.size,urls.length);
    assert.deepEqual(errors,[]);
    console.log('PASS',urls.length,'unique titles and descriptions, internal links, structured data, no runtime errors');
  } finally {await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
