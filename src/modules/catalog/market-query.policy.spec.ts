import { containsPattern,searchTerms,validPriceRange } from './market-query.policy';
import { MarketQuery,FeaturedDto } from './market-query.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
describe('Market search validation',()=>{
 it('escapes literal wildcard characters and caps search terms',()=>{expect(containsPattern('a%b_c')).toBe('%a\\%b\\_c%');expect(searchTerms('  tomates  fraîches  ')).toEqual(['tomates','fraîches']);expect(searchTerms('1 2 3 4 5 6 7 8 9')).toHaveLength(8);});
 it('rejects inverted or overflowing price bounds',()=>{expect(validPriceRange('100','200')).toBe(true);expect(validPriceRange('200','100')).toBe(false);expect(validPriceRange('0','9000000000000001')).toBe(false);});
 it('validates supported segment, currency, availability and sort',async()=>{expect(await validate(plainToInstance(MarketQuery,{segment:'B2B',currency:'CDF',sort:'price_asc',availability:'IN_STOCK'}))).toHaveLength(0);expect((await validate(plainToInstance(MarketQuery,{segment:'ADMIN',sort:'invalid',limit:51}))).length).toBeGreaterThan(0);});
 it('requires explicit featured rank or null',async()=>{expect(await validate(plainToInstance(FeaturedDto,{rank:null}))).toHaveLength(0);expect((await validate(plainToInstance(FeaturedDto,{}))).length).toBeGreaterThan(0);});
});
