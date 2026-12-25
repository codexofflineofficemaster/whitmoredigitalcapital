/** Read-only EVM local-development observer. No signing, broadcasting or ledger writes.
 * Requires a self-hosted local development chain, never a public/mainnet endpoint. */
import { PROD } from './env.js';
const HEX32=/^0x[0-9a-f]{64}$/i, ADDRESS=/^0x[0-9a-f]{40}$/i, QUANTITY=/^0x(?:0|[1-9a-f][0-9a-f]*)$/i;
const TRANSFER='0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const methods=new Set(['eth_chainId','eth_getTransactionByHash','eth_getTransactionReceipt','eth_blockNumber','eth_getBlockByNumber']);
const requireValue=(ok,message)=>{if(!ok)throw new Error(message);};
const quantity=v=>{requireValue(typeof v==='string'&&QUANTITY.test(v)&&v.length<=66,'Invalid RPC quantity');return BigInt(v);};
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
export function localEvmRpc(endpoint,{fetchImpl=fetch}={}){
  requireValue(!PROD&&process.env.WHITMORE_SANDBOX==='1','Local chain observation is sandbox only');
  const url=new URL(endpoint);
  requireValue(url.protocol==='http:'&&['127.0.0.1','[::1]'].includes(url.hostname)&&!url.username&&!url.password&&!url.search&&!url.hash,'Only a local development RPC is supported');
  let id=0;
  return async(method,params=[])=>{
    requireValue(methods.has(method),'Unsupported RPC method');
    const requestId=++id;
    const res=await fetchImpl(url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:requestId,method,params}),signal:AbortSignal.timeout(7000)});
    requireValue(res.ok,'RPC request failed');
    const body=await res.json();
    requireValue(body.jsonrpc==='2.0'&&body.id===requestId&&!body.error&&Object.hasOwn(body,'result'),'RPC response invalid');
    return body.result;
  };
}
export async function observeLocalEvm(rpc,{txHash,recipient,tokenContract=null,confirmations=3}){
  requireValue(!PROD&&process.env.WHITMORE_SANDBOX==='1','Local chain observation is sandbox only');
  requireValue(HEX32.test(txHash)&&ADDRESS.test(recipient)&&(!tokenContract||ADDRESS.test(tokenContract)),'Invalid transaction or address');
  requireValue(Number.isSafeInteger(confirmations)&&confirmations>=1&&confirmations<=100,'Invalid confirmation threshold');
  const chain=quantity(await rpc('eth_chainId'));
  requireValue(chain===31337n||chain===1337n,'Only configured local development chain IDs are supported');
  const receipt=await rpc('eth_getTransactionReceipt',[txHash]);
  if(!receipt)return {status:'pending',transfers:[]};
  requireValue(eq(receipt.transactionHash,txHash)&&HEX32.test(receipt.blockHash),'Receipt does not match transaction');
  const height=quantity(receipt.blockNumber);
  const tip=quantity(await rpc('eth_blockNumber'));
  const count=tip>=height?tip-height+1n:0n;
  const block=await rpc('eth_getBlockByNumber',[receipt.blockNumber,false]);
  if(!block||!eq(block.hash,receipt.blockHash))return {status:'reorg',transfers:[]};
  if(receipt.status!=='0x1')return {status:'failed',transfers:[]};
  if(count<BigInt(confirmations))return {status:'confirming',confirmations:count.toString(),transfers:[]};
  const tx=await rpc('eth_getTransactionByHash',[txHash]);
  requireValue(tx&&eq(tx.hash,txHash)&&eq(tx.blockHash,receipt.blockHash),'Transaction does not match canonical receipt');
  let transfers=[];
  if(!tokenContract){
    const amount=quantity(tx.value);
    if(eq(tx.to,recipient)&&amount>0n)transfers=[{eventId:txHash.toLowerCase()+':native',atomicAmount:amount.toString()}];
  }else{
    requireValue(Array.isArray(receipt.logs),'Missing receipt logs');
    const topic='0x'+recipient.slice(2).toLowerCase().padStart(64,'0');
    for(const log of receipt.logs){
      if(log.removed||!eq(log.address,tokenContract)||!Array.isArray(log.topics)||log.topics.length!==3||!eq(log.topics[0],TRANSFER)||!eq(log.topics[2],topic))continue;
      requireValue(eq(log.transactionHash,txHash)&&eq(log.blockHash,receipt.blockHash)&&HEX32.test(log.data),'Invalid token transfer log');
      const amount=BigInt(log.data), index=quantity(log.logIndex);
      if(amount>0n)transfers.push({eventId:txHash.toLowerCase()+':'+index.toString(),atomicAmount:amount.toString()});
    }
    requireValue(new Set(transfers.map(t=>t.eventId)).size===transfers.length,'Duplicate transfer event');
  }
  return {status:transfers.length?'confirmed':'no_match',chainId:chain.toString(),blockHash:receipt.blockHash,confirmations:count.toString(),transfers};
}
