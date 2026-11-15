import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {test} from 'node:test';
import {authRequest} from '../server/index.js';
import {appleSettings,completeApple,startApple} from '../server/apple.js';
import {localDatabase} from '../server/local-db.js';

const origin = 'https://cash-keeper.example';
const password = 'Hộp-bút-chì-1234!';
const cookie = result => result.headers.get('set-cookie').split(';')[0];
const req = (action,{body,cookie,source=origin} = {}) => new Request(origin+'/api/auth/'+action,{
  method:body === undefined ? 'GET' : 'POST',
  headers:{...(body === undefined ? {} : {origin:source,'content-type':'application/json'}),...(cookie ? {cookie} : {})},
  body:body === undefined ? undefined : JSON.stringify(body)
});

test('email accounts persist, sessions rotate and revoke, and duplicate email is rejected',async t=>{
  const DB = localDatabase(':memory:');
  t.after(()=>DB.close());
  const api = (action,args)=>authRequest(req(action,args),{DB});
  const data = {name:'Người thử',email:'  TEST@example.com  ',password};
  const created = await api('signup',{body:data});
  assert.equal(created.status,200);
  assert.match(created.headers.get('set-cookie'),/^__Host-sotieu-session=.*; HttpOnly; SameSite=Lax;.*; Secure$/);
  const {user,appleConfigured} = await created.json();
  assert.equal(user.email,'test@example.com');
  assert.equal(appleConfigured,false);
  assert.notEqual(DB.prepare('SELECT password_hash FROM accounts').bind().first().password_hash,password);
  const first = cookie(created);
  assert.deepEqual((await (await api('session',{cookie:first})).json()).user,user);
  assert.equal((await api('signup',{body:data})).status,409);
  assert.equal((await api('signin',{body:{email:data.email,password:'incorrect'}})).status,401);
  const signedIn = await api('signin',{body:data,cookie:first});
  assert.equal(signedIn.status,200);
  const second = cookie(signedIn);
  assert.notEqual(second,first);
  assert.equal((await (await api('session',{cookie:first})).json()).user,null);
  assert.equal((await api('signout',{body:{},cookie:second,source:'https://elsewhere.example'})).status,403);
  assert.deepEqual((await (await api('session',{cookie:second})).json()).user,user);
  assert.equal((await api('signout',{body:{},cookie:second})).status,200);
  assert.equal((await (await api('session',{cookie:second})).json()).user,null);
  assert.equal((await api('apple/start',{body:{}})).status,503);
});

test('Apple checks state, nonce, signature and audience, rejects replay, and never links by email',async t=>{
  const DB = localDatabase(':memory:');
  t.after(()=>DB.close());
  const ec = generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const rsa = generateKeyPairSync('rsa',{modulusLength:2048});
  const settings = appleSettings({
    APPLE_CLIENT_ID:'com.example.cashkeeper.web',APPLE_TEAM_ID:'TESTTEAM01',APPLE_KEY_ID:'TESTKEY001',
    APPLE_REDIRECT_URI:origin+'/',APPLE_PRIVATE_KEY:ec.privateKey.export({type:'pkcs8',format:'pem'})
  });
  assert.ok(settings);
  const passwordUser = await authRequest(req('signup',{body:{name:'Email user',email:'same@example.com',password}}),{DB});
  const passwordId = (await passwordUser.json()).user.id;
  const jwk = {...rsa.publicKey.export({format:'jwk'}),kid:'fixture',alg:'RS256'};
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const attempt = async (changes={}, invalidSignature=false)=>{
    const response = await startApple(DB,req('apple/start',{body:{}}),settings);
    const challenge = await response.json();
    const authCookie = cookie(response);
    const now = Math.floor(Date.now()/1000);
    const claims = {
      iss:'https://appleid.apple.com',aud:settings.clientId,sub:'fixture-apple-user',nonce:challenge.nonce,
      exp:now+600,iat:now,email:'same@example.com',email_verified:true,...changes
    };
    const input = encode({kid:jwk.kid,alg:jwk.alg})+'.'+encode(claims);
    const signature = invalidSignature ? Buffer.alloc(256) : sign('sha256',Buffer.from(input),rsa.privateKey);
    const fetcher = async (url,options)=>{
      if (url.endsWith('/keys')) return Response.json({keys:[jwk]});
      assert.equal(url,'https://appleid.apple.com/auth/token');
      assert.equal(options.body.get('client_id'),settings.clientId);
      assert.equal(options.body.get('redirect_uri'),settings.redirectURI);
      const [header,payload,sig] = options.body.get('client_secret').split('.');
      assert.equal(JSON.parse(Buffer.from(header,'base64url')).alg,'ES256');
      assert.ok(verify('sha256',Buffer.from(header+'.'+payload),
        {key:ec.publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(sig,'base64url')));
      return Response.json({id_token:input+'.'+signature.toString('base64url')});
    };
    return (state=challenge.state)=>completeApple(DB,req('apple/complete',{body:{},cookie:authCookie}),
      settings,{state,code:'fixture-code',name:'Apple user'},fetcher);
  };
  const first = await attempt();
  await assert.rejects(first('x'.repeat(43)),{status:401});
  const account = await first();
  assert.notEqual(account.id,passwordId);
  await assert.rejects(first(),{status:401});
  assert.equal((await (await attempt())()).id,account.id);
  await assert.rejects((await attempt({nonce:'wrong'}))(),{status:401});
  await assert.rejects((await attempt({aud:'somebody-else'}))(),{status:401});
  await assert.rejects((await attempt({},true))(),{status:401});
});
