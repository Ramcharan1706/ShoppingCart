import assert from "node:assert/strict";
export const otp="123456", recoveryOtp="654321";
export function mockNeonAuth(env,{adminEmail="admin@example.com",password="Test-only password 2026!"}={}){
 const users=new Map(),admin={id:crypto.randomUUID(),email:adminEmail,emailVerified:true,name:"Owner",password};
 users.set(adminEmail,admin);
 Object.assign(env,{AUTH_MODE:"managed",NEON_AUTH_BASE_URL:"https://ep-test.neonauth.us-east-2.aws.neon.tech/neondb/auth",ADMIN_EMAIL:adminEmail,ADMIN_USER_ID:admin.id});
 let verify=true;
 const response=(data,status=200)=>Response.json(data,{status});
 const view=({password,otpIssued,recovery,...user})=>user;
 const session=user=>response({token:crypto.randomUUID(),user:view(user)});
 async function fetchMock(url,opts={}){
  assert.ok(String(url).startsWith(env.NEON_AUTH_BASE_URL+"/"));
  assert.equal(new Headers(opts.headers).get("origin"),"https://swathi.test");
  const path=String(url).slice(env.NEON_AUTH_BASE_URL.length+1), body=JSON.parse(opts.body??"{}");
  let user=users.get(body.email);
  if(path==="sign-up/email"){
   if(user)return response({},409);
   user={id:crypto.randomUUID(),email:body.email,password:body.password,name:body.name,emailVerified:false,otpIssued:verify};
   users.set(body.email,user);
   return verify?response({token:null,user:view(user)}):session(user);
  }
  if(path==="sign-in/email"){
   if(!user||(verify&&!user.emailVerified)||user.password!==body.password)return response({},401);
   return session(user);
  }
  if(path==="email-otp/send-verification-otp"){if(user&&!user.emailVerified)user.otpIssued=true;return response({success:true});}
  if(path==="email-otp/request-password-reset"){if(user?.emailVerified)user.recovery=true;return response({success:true});}
  if(path==="email-otp/verify-email"){
   if(!user||!user.otpIssued||user.emailVerified||body.otp!==otp)return response({},400);
   user.otpIssued=false;user.emailVerified=true;
   // Verify only, as hosted Better Auth does when auto sign-in is disabled.
   return response({status:true,user:view(user),token:null});
  }
  if(path==="email-otp/reset-password"){
   if(!user?.recovery||body.otp!==recoveryOtp)return response({},400);
   user.password=body.password;user.recovery=false;return response({success:true});
  }
  throw Error("Unexpected Neon authentication endpoint: "+path);
 }
 return {users,fetch:fetchMock,admin,disableConfirmations(){verify=false;},enableConfirmations(){verify=true;}};
}
