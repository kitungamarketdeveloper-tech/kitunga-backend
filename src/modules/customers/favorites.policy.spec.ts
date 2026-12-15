import { favoriteOffers,favoriteAvailability,favoriteDisplayPrice } from './favorites.policy';
import { FavoritesQuery,FavoriteStatusDto } from './favorites.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Favorite offers',()=>{
 const offer={id:'p',current:true,segment:'B2B',currency:'USD',stockUnit:'KG',saleUnit:'SAC',stockPerSale:20,tiers:[{minQuantity:3,unitAmount:3800}]};
 it('filters by segment, currency, allowed units and current version',()=>{expect(favoriteOffers([offer,{...offer,currency:'CDF'},{...offer,current:false},{...offer,segment:'B2C'}],'KG',['KG','SAC'],100,'B2B','USD')).toHaveLength(1);expect(favoriteOffers([offer],'KG',['KG'],100,'B2B','USD')).toEqual([]);});
 it('checks the minimum number of packages rather than merely positive stock',()=>{const result=favoriteOffers([offer],'KG',['KG','SAC'],59,'B2B','USD');expect(result[0]).toMatchObject({minQuantity:3,maxQuantity:2,purchasable:false});expect(favoriteAvailability(result,true).status).toBe('OUT_OF_STOCK');});
 it('separates offer availability from customer business eligibility',()=>{const result=favoriteOffers([offer],'KG',['KG','SAC'],60,'B2B','USD');expect(favoriteAvailability(result,false)).toEqual({status:'AVAILABLE',purchasable:false,segmentEligible:false});expect(favoriteAvailability([],true).status).toBe('NO_OFFER');});
 it('prefers the lowest available initial price, or null without offers',()=>{expect(favoriteDisplayPrice([{tiers:offer.tiers,purchasable:true},{tiers:[{minQuantity:1,unitAmount:100}],purchasable:false}])).toBe('3800');expect(favoriteDisplayPrice([])).toBeNull();});
 it('validates page bounds and status batch IDs',async()=>{expect(await validate(plainToInstance(FavoritesQuery,{segment:'B2B',currency:'CDF',limit:50}))).toHaveLength(0);expect((await validate(plainToInstance(FavoritesQuery,{limit:51}))).length).toBeGreaterThan(0);expect((await validate(plainToInstance(FavoriteStatusDto,{productIds:['invalid']}))).length).toBeGreaterThan(0);});
});
