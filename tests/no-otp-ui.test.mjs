import {test} from "node:test";
import assert from "node:assert/strict";
import {JSDOM} from "jsdom";
import React,{act} from "react";
import {database,session,call,password} from "./harness.mjs";
import {mockNeonAuth} from "./mock-neon-auth.mjs";
import Store from "../app/page.tsx";

test("Temporary signup UI opens the customer profile without requesting a verification code",async(t)=>{
  const {window}=new JSDOM('<main id="app"></main>',{url:"https://example.test/"});
  const {document}=window;
  const env={DB:database(),REQUIRE_EMAIL_VERIFICATION:"false"},mock=mockNeonAuth(env),buyer=session(env);
  mock.disableConfirmations();
  const previous=globalThis.fetch;
  t.after(()=>{globalThis.fetch=previous;window.close();});
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,window,document,location:window.location,localStorage:window.localStorage,FormData:window.FormData,HTMLElement:window.HTMLElement,fetch:(url,opts)=>String(url).startsWith("/api/")?buyer(url,opts):mock.fetch(url,opts)});
  window.scrollTo=()=>{};
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const {createRoot}=await import("react-dom/client");
  const root=createRoot(document.querySelector("#app"));
  const button=(text)=>[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")===text||b.textContent.trim()===text);
  const click=async b=>{const el=typeof b==="string"?button(b):b;assert.ok(el);await act(async()=>{el.click();await new Promise(r=>setTimeout(r,150));});};
  await call(buyer,"store");
  try{
    await act(async()=>{root.render(React.createElement(Store));await new Promise(r=>setTimeout(r,100));});
    await click("My account");
    assert.equal(button("Verify your email"),undefined);
    assert.ok(button("Forgot password?"));
    await click("Create account");
    const form=document.querySelector("form.profile");
    assert.doesNotMatch(form.textContent,/Confirm your email to activate/);
    for(const [name,value] of Object.entries({name:"No OTP Shopper",email:"no-otp-ui@example.com",phone:"9876543210",password,confirm:password}))form.elements.namedItem(name).value=value;
    await click(form.querySelector("button.primary"));
    const dialog=document.querySelector("dialog");
    assert.match(dialog.textContent,/Hello, No OTP Shopper/);
    assert.match(dialog.textContent,/Not verified/);
    assert.equal(dialog.querySelector("input[name=code]"),null);
    assert.equal((await (await call(buyer,"store")).json()).config.emailVerified,false);
  } finally { await act(async()=>root.unmount()); }
});
