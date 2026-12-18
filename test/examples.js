// Words whose reading has been agreed. Run: node test/examples.js
const { transliterate } = require('../transliterate.js');
const WORDS = [
  ['ܘܰܨܠܳܝ','waṣloy'],
  ['ܘܰܛܥܳܝ',"waṭ'oy"],
  ['ܐܰܒܽܘܟ̣ܝ','abuḵ'],
  ['ܪܰܒܳܐܝ','raboy'],
  ['ܠܗܳܝ','lhoy'],
  ['ܨܠܳܬ̣ܗ̇','ṣlotheh'],
  ['ܕܰܟܪܺܝܗ̇','daḵrih'],
  ['ܦ̣ܰܢܳܝ','fanoy'],
  ['ܫܶܐܠܳܬ̣ܗܽܘܢ','šeloth-hun'],
  ['ܒܥܳܝ',"b'oy"],
  ['ܘܰܒܒܳܥܽܘܬ̣ܶܟ̣',"wab-bo'utheḵ"],
  ['ܘܰܒܥܳܝ',"wab'oy"],
  ['ܨܠܘܬ̣ܶܟ̣ܝ̄','ṣlotheḵ'],
  ['ܟܬ̈ܳܒ̈ܐ','ktobe'],
  ['ܟܬܒ̈ܐ','ktbe'],
  ['ܟܬܒ̈ܶܐ','ktbe'],
  ['ܡܰܠܟ̈ܶܐ','malke'],
  ['ܐܰܒ݂ܳܐ','avo'],
  ['ܡܳܪܝ','mor'],
  ['ܐܺܝܬܰܘܗܝ','ithaw'],
  ['ܥܰܒ݂ܕ̈ܶܐ',"'avde"],
  ['ܒܰܝܬܳܐ','bayto'],
  ['ܣܽܘܪܝܳܐܝܬ','suryoith'],
  ['ܕܰܢܩܰܘܽܘܢ','danqawun'],
  ['ܠܰܝܬܰܘܗ̄ܝ̄','laythaw'],
  ['ܕܰܚܢܳܢܳܟܼ','daḥnonoḵ'],
  ['ܠܳܗܿ','loh'],
  ['ܐܶܬ݂ܡܳܠܝ','ethmol'],
  ['ܪܳܘܰܝܳܐ','rowayo'],
  ['ܐܰܟܡܳܐ','aḵmo'],
  ['ܠܳܟ','loḵ'],
  ['ܣܶܕܪܳܐ','seḏro'],
  ['ܦܰܓܪܳܐ','faġro'],
  ['ܡܒܰܪܰܟ','mbaraḵ'],
  ['ܩܰܕܺܝܫܳܐ','qadišo'],
  ['ܘܩܰܕܺܝܫܳܐ','wqadišo'],
  ['ܚܰܟܺܝܡܳܐ','ḥakimo'],
  ['ܙܰܕܺܝ̈ܩܶܐ','zadiqe'],
  ['ܘܫܰܕܰܪ','wšadar'],
  ['ܘܰܡܗܰܕܰܪ','wamhadar'],
  ['ܢܰܓܶܢ','nagen'],
];
let bad = 0;
for (const [syriac, want] of WORDS) {
  const got = transliterate(syriac).toLowerCase();
  if (got !== want) { bad++; console.log(`${syriac}: want ${want}, got ${got}`); }
}
console.log(`${WORDS.length - bad}/${WORDS.length} agreed words correct`);
process.exit(bad ? 1 : 0);
