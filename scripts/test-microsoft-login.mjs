import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture} from './portal-test-support.mjs';
const source=readFileSync('dist/server/index.js','utf8');
const {verifyMicrosoftToken,PortalJOSE,microsoftClientCredential}=await import('data:text/javascript;base64,'+Buffer.from(source+'\nexport {verifyMicrosoftToken,PortalJOSE,microsoftClientCredential};').toString('base64'));
const f=await fixture({gardens:[{id:'g1',name:'Garden 1',address:'Test 1',customer:'A',area:10,budget:5},{id:'g2',name:'Garden 2',address:'Test 2',customer:'B',area:20,budget:5}]});
const env={...f.env,PORTAL_AUTH_MODE:'microsoft',PORTAL_PUBLIC_ORIGIN:'https://example.test',MS_TENANT_ID:'11111111-1111-4111-8111-111111111111',MS_CLIENT_ID:'22222222-2222-4222-8222-222222222222',MS_ADMIN_OBJECT_ID:'33333333-3333-4333-8333-333333333333',MS_ADMIN_EMAIL:'anton@korsbjerg.dk',MS_CLIENT_SECRET:'mock-secret',RESEND_API_KEY:'mock-mail',MAIL_FROM:'Gardening <gardening@example.test>'};
const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk={...await crypto.subtle.exportKey('jwk',pair.publicKey),kid:'test-key',alg:'RS256',use:'sig'},keySet=PortalJOSE.createLocalJWKSet({keys:[jwk]});
function claims(nonce){return {iss:'https://login.microsoftonline.com/'+env.MS_TENANT_ID+'/v2.0',aud:env.MS_CLIENT_ID,tid:env.MS_TENANT_ID,oid:env.MS_ADMIN_OBJECT_ID,sub:'test-subject',nonce,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+300}}
async function jwt(c){const head=Buffer.from(JSON.stringify({alg:'RS256',kid:jwk.kid})).toString('base64url'),body=Buffer.from(JSON.stringify(c)).toString('base64url'),input=head+'.'+body;return input+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(input))).toString('base64url')}
const certPair=await crypto.subtle.generateKey({name:'RSA-PSS',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const privatePem='-----BEGIN PRIVATE KEY-----\n'+Buffer.from(await crypto.subtle.exportKey('pkcs8',certPair.privateKey)).toString('base64').match(/.{1,64}/g).join('\n')+'\n-----END PRIVATE KEY-----';
const certEnv={...env,MS_CLIENT_SECRET:'',MS_CLIENT_PRIVATE_KEY:privatePem,MS_CLIENT_CERT_SHA256:'a'.repeat(43)};
const credential=await microsoftClientCredential(certEnv);assert(!credential.client_secret);assert.equal(credential.client_assertion_type,'urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
const assertion=await PortalJOSE.jwtVerify(credential.client_assertion,certPair.publicKey,{algorithms:['PS256'],issuer:env.MS_CLIENT_ID,audience:'https://login.microsoftonline.com/'+env.MS_TENANT_ID+'/oauth2/v2.0/token'});assert.equal(assertion.payload.sub,env.MS_CLIENT_ID);assert.equal(assertion.protectedHeader['x5t#S256'],certEnv.MS_CLIENT_CERT_SHA256);assert(assertion.payload.exp-assertion.payload.iat<=300);assert.notEqual((await microsoftClientCredential(certEnv)).client_assertion,credential.client_assertion);
await assert.rejects(()=>microsoftClientCredential({...certEnv,MS_CLIENT_CERT_SHA256:'invalid'}));
await verifyMicrosoftToken(await jwt(claims('nonce')),env,'nonce',keySet);
const peterId='44444444-4444-4444-8444-444444444444',additional=JSON.stringify([{objectId:peterId,email:'peter@korsbjerg.dk',name:'Peter Korsbjerg'}]);
await verifyMicrosoftToken(await jwt({...claims('nonce'),oid:peterId}),{...env,MS_ADDITIONAL_ADMINS:additional},'nonce',keySet);
const peterToken=await jwt({...claims('nonce'),oid:peterId});
await assert.rejects(()=>verifyMicrosoftToken(peterToken,env,'nonce',keySet));
await assert.rejects(()=>verifyMicrosoftToken(peterToken,{...env,MS_ADDITIONAL_ADMINS:'invalid'},'nonce',keySet));
for(const changes of [{aud:'wrong-client'},{iss:'https://evil.test'},{tid:'wrong-tenant'},{oid:'wrong-object'},{nonce:'wrong-nonce'},{exp:1}])await assert.rejects(()=>jwt({...claims('nonce'),...changes}).then(t=>verifyMicrosoftToken(t,env,'nonce',keySet)));
assert.equal((await f.worker.fetch(new Request('https://example.test/api/me',{headers:{'oai-authenticated-user-id':'owner','oai-authenticated-user-email':'owner@example.test'}}),env)).status,401);
function client(){const jar=new Map();let csrf='';return {jar,async call(path,method='GET',body,extra={}){const r=await f.worker.fetch(new Request('https://example.test'+path,{method,headers:{origin:'https://example.test',cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),'x-csrf-token':csrf,...(body?{'Content-Type':'application/json'}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})}),env);for(const c of r.headers.getSetCookie()){for(const part of c.split(/, (?=__Host-)/)){const [kv]=part.split(';'),i=kv.indexOf('=');jar.set(kv.slice(0,i),kv.slice(i+1))}}if(path==='/api/me'&&r.ok)csrf=(await r.clone().json()).csrf;return r}}}
const admin=client(),start=await admin.call('/auth/microsoft');assert.equal(start.status,302);const redirect=new URL(start.headers.get('location'));assert.equal(redirect.origin,'https://login.microsoftonline.com');assert.equal(redirect.searchParams.get('code_challenge_method'),'S256');
const state=redirect.searchParams.get('state'),oauthRow=f.DB.sqlite.prepare("SELECT * FROM portal_auth_tokens WHERE kind='oauth'").get(),oauth=JSON.parse(oauthRow.payload);
assert.equal((await client().call('/auth/microsoft/callback?state='+state+'&code=mock')).status,403);assert.equal(f.DB.sqlite.prepare('SELECT used_at FROM portal_auth_tokens WHERE token_hash=?').get(oauthRow.token_hash).used_at,null);
const realFetch=globalThis.fetch,mails=[];
globalThis.fetch=async(url,options)=>{const u=String(url);if(u.endsWith('/oauth2/v2.0/token')){assert.equal(options.body.get('code_verifier'),oauth.verifier);return Response.json({id_token:await jwt(claims(oauth.nonce))})}if(u.endsWith('/discovery/v2.0/keys'))return Response.json({keys:[jwk]});if(u==='https://api.resend.com/emails'){mails.push(JSON.parse(options.body));return Response.json({id:'mock-'+mails.length})}throw Error('Unexpected external request')};
try{
 const callback=await admin.call('/auth/microsoft/callback?state='+state+'&code=mock');assert.equal(callback.status,302);assert.equal(callback.headers.get('location'),'/kontor');assert.match(callback.headers.get('set-cookie'),/HttpOnly/);assert.equal((await admin.call('/auth/microsoft/callback?state='+state+'&code=mock')).status,403);
 const me=await admin.call('/api/me');assert.equal(me.status,200);assert.equal((await me.json()).user.role,'administrator');
 env.MS_ADDITIONAL_ADMINS=additional;
 const peter=client(),peterStart=new URL((await peter.call('/auth/microsoft')).headers.get('location')),peterState=peterStart.searchParams.get('state');
 const peterOAuth=JSON.parse(f.DB.sqlite.prepare("SELECT payload FROM portal_auth_tokens WHERE kind='oauth' AND used_at IS NULL").get().payload);
 globalThis.fetch=async(url,options)=>String(url).endsWith('/oauth2/v2.0/token')?Response.json({id_token:await jwt({...claims(peterOAuth.nonce),oid:peterId,email:'untrusted@example.test',name:'Untrusted name'})}):realFetch(url,options);
 assert.equal((await peter.call('/auth/microsoft/callback?state='+peterState+'&code=peter')).status,302);
 const peterMe=await(await peter.call('/api/me')).json();assert.equal(peterMe.user.email,'peter@korsbjerg.dk');assert.equal(peterMe.user.role,'administrator');
 assert.equal((await peter.call('/api/access')).status,200);
 env.MS_ADDITIONAL_ADMINS='[]';assert.equal((await peter.call('/api/me')).status,403);assert.equal((await admin.call('/api/me')).status,200);
 env.MS_ADDITIONAL_ADMINS=additional;
 globalThis.fetch=async(url,options)=>{if(String(url)==='https://api.resend.com/emails'){mails.push(JSON.parse(options.body));return Response.json({id:'mock-'+mails.length})}throw Error('Unexpected external request')};
 const body={name:'Customer A',email:'customer@example.test',role:'customer',gardens:['g1'],delivery:'email'};
 const exported=await admin.call('/api/access/export');assert.equal(exported.status,200);assert.equal((await exported.json()).format,'korsbjerg-portal-state-v1');
 const invitation=await admin.call('/api/access/invitations','POST',body);assert.equal(invitation.status,201);const invite=await invitation.json();assert.equal(invite.sent,true);assert.deepEqual(mails.at(-1).to,['customer@example.test']);assert(mails.at(-1).text.includes(invite.url));assert(invite.url.startsWith('https://example.test/login#invite='));
 assert.equal((await admin.call('/api/access/invitations','POST',{...body,email:'promote@example.test',role:'administrator'})).status,403);
 const customer=client(),token=new URL(invite.url).hash.slice('#invite='.length),accepted=await customer.call('/auth/customer/accept','POST',{token,email:'attacker@example.test',gardens:['g2']});assert.equal(accepted.status,200);assert.equal((await customer.call('/auth/customer/accept','POST',{token})).status,403);
 const customerMe=await customer.call('/api/me');assert.equal((await customerMe.json()).user.email,'customer@example.test');const own=await(await customer.call('/api/state')).json();assert.deepEqual(own.state.gardens.map(g=>g.id),['g1']);assert.equal((await customer.call('/api/state','PUT',{state:f.state(),etag:own.etag})).status,403);assert.equal((await customer.call('/api/access')).status,403);assert.equal((await customer.call('/api/access/export')).status,403);
 const known=await client().call('/auth/customer/link','POST',{email:'customer@example.test'}),unknown=await client().call('/auth/customer/link','POST',{email:'nobody@example.test'});assert.deepEqual(await known.json(),await unknown.json());
 const loginToken=mails.at(-1).text.match(/#login=([a-f0-9]{64})/)[1],returning=client();assert.equal((await returning.call('/auth/customer/verify','POST',{token:loginToken})).status,200);assert.equal((await returning.call('/auth/customer/verify','POST',{token:loginToken})).status,403);
 assert.equal((await client().call('/auth/customer/link','POST',{email:'bad@example.test'},{origin:'https://evil.test'})).status,403);
 const id=f.DB.sqlite.prepare('SELECT id FROM portal_users WHERE email=?').get('customer@example.test').id;f.DB.sqlite.prepare('UPDATE portal_users SET active=0 WHERE id=?').run(id);assert.equal((await returning.call('/api/me')).status,403);f.DB.sqlite.prepare('UPDATE portal_users SET active=1 WHERE id=?').run(id);await customer.call('/api/session/logout','POST',{});assert.equal((await returning.call('/api/me')).status,401);
 const loginPage=await(await client().call('/login')).text();assert(loginPage.includes('Log ind med Microsoft 365'));assert(loginPage.includes('Opret min konto'));assert(!loginPage.includes(env.MS_CLIENT_SECRET));
}finally{globalThis.fetch=realFetch}
console.log('PASS: Microsoft code + PKCE + browser binding; RS256 issuer/audience/tenant/object/nonce/expiry validation; replay blocked; spoofed headers ignored; email invitations; fixed invite identity/gardens; customer isolation; one-time email login; generic login response; Origin checks; logout and suspension. No real emails sent.');
