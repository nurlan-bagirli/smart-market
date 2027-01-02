import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseReceiptLines, validReceiptLine, monthBounds, csvCell, bakuDate, parseShoppingEntry, parsePriceCandidates, parseQrPrice, shoppingPriceQuote, shoppingLineTotal, parseProductLabel} from '../src/lib/market.ts';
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

test('shopping phrases accept dot or comma and Azerbaijani or international units',()=>{
 for(const text of ['un 0.5kq','un 0,5kq','un 0.5 kg','un 0,5 KG','0,5 kq un']){
  assert.deepEqual(parseShoppingEntry(text),{name:'un',quantity:0.5,unit:'kq',detected:true,valid:true});
 }
 assert.deepEqual(parseShoppingEntry('çörək 1 ədəd'),{name:'çörək',quantity:1,unit:'ədəd',detected:true,valid:true});
 assert.deepEqual(parseShoppingEntry('süd 1,5 litr'),{name:'süd',quantity:1.5,unit:'litr',detected:true,valid:true});
 assert.deepEqual(parseShoppingEntry('su 500ml'),{name:'su',quantity:500,unit:'ml',detected:true,valid:true});
});
test('shopping names with digits and bad quantities are handled safely',()=>{
 assert.deepEqual(parseShoppingEntry('7UP'),{name:'7UP',quantity:1,unit:'ədəd',detected:false,valid:true});
 assert.deepEqual(parseShoppingEntry('Süd 3.2%'),{name:'Süd 3.2%',quantity:1,unit:'ədəd',detected:false,valid:true});
 assert.equal(parseShoppingEntry('un 0kg').valid,false);
 assert.equal(parseShoppingEntry('un -1kg').valid,false);
 assert.equal(parseShoppingEntry('un 0,0005kg').valid,false);
 assert.equal(parseShoppingEntry('un 10000000kg').valid,false);
});

test('shelf OCR extracts candidate prices without mistaking a kilogram quantity',()=>{
 const result=parsePriceCandidates('Çörək\n1,49 ₼\n0.50 kq\n13 rəqəm\nAZN 2.25');
 assert.ok(result.some(x=>x.value===1.49));
 assert.ok(result.some(x=>x.value===2.25));
 assert.ok(!result.some(x=>x.value===0.50));
 assert.equal(parsePriceCandidates('2 99 ₼').some(x=>x.value===2.99),true);
});
test('QR pricing requires explicit AZN price and never reads product codes as prices',()=>{
 assert.equal(parseQrPrice('4761234567890'),null);
 assert.equal(parseQrPrice('https://store.example/item/123?price=2.35&currency=AZN'),2.35);
 assert.equal(parseQrPrice('https://store.example/item/123?price=2.35'),null);
 assert.equal(parseQrPrice('{"unit_price":"1,45","currency":"AZN"}'),1.45);
 assert.equal(parseQrPrice('qiymət: 1,25 ₼'),1.25);
 assert.equal(parseQrPrice('{"total":20,"currency":"AZN"}'),null);
});

test('weighed and liquid price quotes preserve equivalent quantities and round once',()=>{
 assert.deepEqual(shoppingPriceQuote(500,'qram',3.99,'standard'),{quantity:0.5,unit:'kq',unitPrice:3.99,total:2,valid:true});
 assert.equal(shoppingPriceQuote(0.5,'kq',3.99,'unit').total,2);
 assert.deepEqual(shoppingPriceQuote(500,'ml',3.99,'standard'),{quantity:0.5,unit:'litr',unitPrice:3.99,total:2,valid:true});
 assert.equal(shoppingPriceQuote(1,'ədəd',0.85,'unit').total,0.85);
 assert.deepEqual(shoppingPriceQuote(500,'qram',2,'total'),{quantity:0.5,unit:'kq',unitPrice:4,total:2,valid:true});
 assert.equal(shoppingPriceQuote(0.5,'qram',3.99,'standard').valid,false);
 assert.equal(shoppingPriceQuote(1,'ədəd',1.001,'unit').valid,false);
 assert.equal(shoppingLineTotal(0.5,3.99)+shoppingLineTotal(0.5,3.99),4);
});


test('product label extracts the name, price and pack size without inventing a quantity',()=>{
 const result=parseProductLabel('Azərsüd Süd 1 L\n2,35 ₼\n4761234567890');
 assert.equal(result.name,'Azərsüd Süd 1 L');
 assert.equal(result.unit,'ədəd');
 assert.deepEqual(result.prices.map(x=>x.value),[2.35]);
});
test('weighted label recognizes kilogram pricing and ambiguous discounts remain choices',()=>{
 const result=parseProductLabel('Alma Golden\nKöhnə qiymət 3,29 ₼\nEndirim 2,49 ₼/kq');
 assert.equal(result.name,'Alma Golden');
 assert.equal(result.unit,'kq');
 assert.deepEqual(result.prices.map(x=>x.value),[3.29,2.49]);
});
test('barcode-only and metadata-only photos do not invent product data',()=>{
 const result=parseProductLabel('4761234567890\nTarix 02.01.2027\nBarkod: 4761234567890\n0.50 kq');
 assert.equal(result.name,'');
 assert.deepEqual(result.prices,[]);
});
test('plain text labels permit manual review of a possible price',()=>{
 const result=parseProductLabel('Çörək 0,85');
 assert.equal(result.name,'Çörək');
 assert.equal(result.prices[0].value,0.85);
});

test('a package of flour is a piece, not automatically one kilogram of weighed goods',()=>{
 const result=parseProductLabel('Un 1.00 kq\n1,99 ₼');
 assert.equal(result.name,'Un 1.00 kq');
 assert.equal(result.unit,'ədəd');
 assert.deepEqual(result.prices.map(x=>x.value),[1.99]);
});
