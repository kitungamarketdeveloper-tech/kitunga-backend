export type PickupFields={
 userId:string;role:string;revision:number;firstName:string;lastName:string;farmName:string|null;
 commune:string;address:string;pickupCity:string|null;pickupLandmark:string|null;pickupInstructions:string|null;
 latitude:number|null;longitude:number|null;
};
export function validPickupCoordinates(latitude:number|null|undefined,longitude:number|null|undefined){
 if(latitude==null||longitude==null)return latitude==null&&longitude==null;
 return Number.isFinite(latitude)&&Number.isFinite(longitude)&&latitude>=-90&&latitude<=90&&longitude>=-180&&longitude<=180;
}
export function farmerProfileComplete(p:PickupFields|null|undefined){
 return !!p&&p.role==='FARMER'&&[p.firstName,p.lastName,p.farmName,p.pickupCity,p.commune,p.address].every(v=>typeof v==='string'&&v.trim().length>0)&&validPickupCoordinates(p.latitude,p.longitude);
}
export function pickupView(p:PickupFields|null|undefined){
 return {city:p?.pickupCity??null,commune:p?.commune??null,address:p?.address??null,landmark:p?.pickupLandmark??null,instructions:p?.pickupInstructions??null,
 latitude:p?.latitude??null,longitude:p?.longitude??null,complete:farmerProfileComplete(p),hasCoordinates:!!p&&p.latitude!==null&&p.longitude!==null&&validPickupCoordinates(p.latitude,p.longitude)};
}
export function pickupSnapshot(p:PickupFields){
 if(!farmerProfileComplete(p))throw new Error('Lieu de collecte incomplet');
 return {type:'FARMER_PICKUP' as const,farmerId:p.userId,profileRevision:p.revision,farmName:p.farmName!,city:p.pickupCity!,commune:p.commune,address:p.address,
 landmark:p.pickupLandmark,instructions:p.pickupInstructions,latitude:p.latitude,longitude:p.longitude};
}
