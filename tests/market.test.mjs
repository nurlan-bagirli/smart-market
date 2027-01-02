import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseReceiptLines, validReceiptLine, monthBounds, csvCell, bakuDate} from '../src/lib/market.ts';
test('receipt parser handles decimal weights and ignores totals',()=>{
 const lines=parseReceiptLines('Pomidor (kq) 0,750 2,40 1,80\nSüd 2 1.25 2.50\nCəmi 2 1.25 2.50\nƏDV 1 0.10 0.10');
 assert.deepEqual(lines,[{raw_name:'Pomidor',quantity:0.75,unit_price:2.4,line_total:1.8},{raw_name:'Süd',quantity:2,unit_price:1.25,line_total:2.5}]);
});
test('invalid receipt rows are rejected',()=>{
 assert.equal(validReceiptLine({raw_name:'',quantity:1,unit_price:1,line_total:1}),false);
 assert.equal(validReceiptLine({raw_name:'Süd',quantity:0,unit_price:1,line_total:0}),false);
 assert.equal(validReceiptLine({raw_name:'Süd',quantity:1,unit_price:-1,line_total:1}),false);
 assert.equal(validReceiptLine({raw_name:'Süd',quantity:1,unit_price:1,line_total:1}),true);
});
test('month filters are half-open and independent of device timezone',()=>{
 assert.deepEqual(monthBounds('2026-12'),{start:'2026-12-01',next:'2027-01-01',timestampStart:'2026-12-01T00:00:00+04:00',timestampNext:'2027-01-01T00:00:00+04:00'});
 assert.equal(monthBounds('2027-02').next,'2027-03-01');
});
test('CSV escapes quotes and formula injection',()=>{
 assert.equal(csvCell('A,"B"'),'"A,""B"""');
 assert.equal(csvCell('=HYPERLINK("x")'),'"\'=HYPERLINK(""x"")"');
 assert.equal(csvCell(12.5),'"12.5"');
});

test("Azerbaijan day boundary",()=>assert.equal(bakuDate(new Date("2027-01-01T21:00:00Z")),"2027-01-02"));
