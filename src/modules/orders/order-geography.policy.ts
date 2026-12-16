export const DISTANCE_METHOD='WGS84_GEODESIC' as const;
export type OrderGeoRow={orderId:string;checkoutId:string;farmerId:string;reference:string;pickupReady:boolean;deliveryReady:boolean;distanceMeters:number|null};
export function coordinateIssue(row:Pick<OrderGeoRow,'pickupReady'|'deliveryReady'>){
 if(!row.pickupReady&&!row.deliveryReady)return 'MISSING_BOTH';
 if(!row.pickupReady)return 'MISSING_PICKUP';
 if(!row.deliveryReady)return 'MISSING_DELIVERY';
 return null;
}
export function geographyView(rows:readonly OrderGeoRow[],admin:boolean){
 const orders=rows.map(r=>({orderId:r.orderId,reference:r.reference,pickupType:'FARMER_PICKUP' as const,pickupReady:r.pickupReady,deliveryReady:r.deliveryReady,issue:coordinateIssue(r),
  ...(admin?{farmerId:r.farmerId,distanceMeters:r.distanceMeters}:{}),
  roadDistanceMeters:null,estimatedDurationSeconds:null}));
 return {method:DISTANCE_METHOD,coordinatesComplete:rows.length>0&&rows.every(r=>r.pickupReady&&r.deliveryReady&&r.distanceMeters!==null),roadRoutingAvailable:false,orders};
}
