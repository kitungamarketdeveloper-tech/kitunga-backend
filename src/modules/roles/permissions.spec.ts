import { can, PERMISSIONS } from './permissions';
describe('Administrative RBAC',()=>{
  const admin={role:'ADMIN',active:true,superAdmin:false,permissions:[{permission:'users.read'}]};
  it('grants explicit permission',()=>expect(can(admin,'users.read')).toBe(true));
  it('denies ungranted permission',()=>expect(can(admin,'users.manage')).toBe(false));
  it('denies non-admin despite a grant',()=>expect(can({...admin,role:'CUSTOMER'},'users.read')).toBe(false));
  it('denies suspended admin',()=>expect(can({...admin,active:false,superAdmin:true},'users.read')).toBe(false));
  it('allows active superadmin every declared permission',()=>expect(PERMISSIONS.every(p=>can({...admin,superAdmin:true},p))).toBe(true));
});
