import { setupMixTunnel, mixFetch, disconnectMixTunnel } from '@nymproject/mix-fetch';
const t=()=>Date.now();
async function timed(n,fn){const s=t();try{const v=await fn();console.log(n,'OK',t()-s,JSON.stringify(v).slice(0,200));}catch(e){console.log(n,'FAIL',t()-s,String(e?.message||e));}}
await timed('setup',async()=>{await setupMixTunnel({disableCoverTraffic:true,disablePoissonTraffic:true,debug:true,connectTimeoutMs:90000,iprMaxAttempts:5});return 'ready';});
await timed('mix_http_example',async()=>(await mixFetch('http://example.com/')).status);
await timed('mix_https_example',async()=>(await mixFetch('https://example.com/')).status);
await timed('mix_ip_echo',async()=>(await (await mixFetch('https://api.ipify.org?format=json')).json()).ip);
await timed('mix_rpc',async()=>(await (await mixFetch('https://data-seed-prebsc-1-s1.binance.org:8545',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_blockNumber',params:[]})})).json()).result);
await disconnectMixTunnel(); console.log('done');
