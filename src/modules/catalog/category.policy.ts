export const UNIT_DEFINITIONS=[
 {code:'KG',label:'Kilogramme',symbol:'kg',kind:'WEIGHT'},
 {code:'BOTTE',label:'Botte',symbol:'botte',kind:'PACKAGE'},
 {code:'PLATEAU',label:'Plateau',symbol:'plateau',kind:'PACKAGE'},
 {code:'CAISSE',label:'Caisse',symbol:'caisse',kind:'PACKAGE'},
 {code:'SAC',label:'Sac',symbol:'sac',kind:'PACKAGE'},
 {code:'CASIER',label:'Casier',symbol:'casier',kind:'PACKAGE'},
 {code:'PIECE',label:'Pièce',symbol:'pièce',kind:'COUNT'},
 {code:'CAGEOT',label:'Cageot',symbol:'cageot',kind:'PACKAGE'},
] as const;
export const UNITS=UNIT_DEFINITIONS.map(u=>u.code);
export function validUnits(units:readonly string[]){
 return units.length>0&&units.length<=UNITS.length&&new Set(units).size===units.length&&units.every(u=>UNITS.some(code=>code===u));
}
export function unitsCover(allowed:readonly string[],used:readonly string[]){
 return validUnits(allowed)&&used.every(unit=>allowed.includes(unit));
}
export function effectiveCategoryActive(category:{active:boolean;parentId:string|null;parent?:{active:boolean}|null}){
 return category.active&&(category.parentId===null||category.parent?.active===true);
}
