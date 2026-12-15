import { riderEligible,riderScopes,riderPasswordScope } from './rider-auth.policy';
import { farmerScopes,farmerPasswordScope } from './farmer-auth.policy';
import { can } from '../roles/permissions';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ProvisionRiderDto,RiderTicketDto } from './rider-auth.dto';
describe('Rider account policy',()=>{
 const pending={role:'RIDER',active:true,passwordHash:null,riderIdentity:{activatedAt:null}};
 const activated={...pending,passwordHash:'hash',riderIdentity:{activatedAt:new Date()}};
 it('requires administrative identity and an active Rider account',()=>{
  expect(riderEligible(null,'ACTIVATION')).toBe(false);
  expect(riderEligible({...pending,riderIdentity:null},'ACTIVATION')).toBe(false);
  expect(riderEligible({...pending,active:false},'ACTIVATION')).toBe(false);
  for(const role of ['CUSTOMER','FARMER','ADMIN'])expect(riderEligible({...pending,role},'ACTIVATION')).toBe(false);
  expect(riderEligible(pending,'ACTIVATION')).toBe(true);
 });
 it('separates first activation from recovery and login',()=>{
  expect(riderEligible(pending,'RECOVERY')).toBe(false);
  expect(riderEligible(activated,'ACTIVATION')).toBe(false);
  expect(riderEligible(activated,'RECOVERY')).toBe(true);
  expect(riderEligible({...activated,passwordHash:null},'RECOVERY')).toBe(false);
 });
 it('separates secrets by purpose and application',()=>{
  const phone='+243812345678',a=riderScopes(phone,'ACTIVATION'),r=riderScopes(phone,'RECOVERY'),f=farmerScopes(phone,'RECOVERY');
  expect(new Set([a.otp,a.ticket,r.otp,r.ticket,f.otp,f.ticket,riderPasswordScope('x'),farmerPasswordScope('x')]).size).toBe(8);
 });
 it('requires a specific administrative permission',()=>{
  const actor={role:'ADMIN',active:true,superAdmin:false,permissions:[{permission:'riders.provision'}]};
  expect(can(actor,'riders.provision')).toBe(true);
  expect(can({...actor,role:'RIDER'},'riders.provision')).toBe(false);
  expect(can({...actor,active:false},'riders.provision')).toBe(false);
  expect(can({...actor,permissions:[{permission:'riders.read'}]},'riders.provision')).toBe(false);
 });
 it('validates employee code and mandatory names without a password',async()=>{
  const data={phone:'+243812345678',firstName:' Jean ',lastName:'Kabongo',employeeCode:' kt-r-001 ',reason:'Nouvelle recrue'};
  const dto=plainToInstance(ProvisionRiderDto,data);
  expect(dto.employeeCode).toBe('KT-R-001');expect(dto.firstName).toBe('Jean');expect(await validate(dto)).toHaveLength(0);
  expect((await validate(plainToInstance(ProvisionRiderDto,{...data,employeeCode:'?'}))).length).toBeGreaterThan(0);
  expect((await validate(plainToInstance(RiderTicketDto,{phone:data.phone,password:'1234',ticket:'a'.repeat(43)}))).length).toBeGreaterThan(0);
 });
});
