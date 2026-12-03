// Provisioning is only reached after the durable, explicit "write to the maker" intent.
export async function inquiryIdentity(steps:{known:()=>Promise<boolean>;detached:()=>Promise<boolean>;consume:()=>Promise<boolean>;create:()=>Promise<boolean>}){
 if(await steps.known())return true;
 if(await steps.detached())return false;
 if(!await steps.consume())return false;
 return steps.create();
}
