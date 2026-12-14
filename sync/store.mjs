// Serialize mutations across tabs, including pending/acknowledged checkpoints.
import {emptyDoc} from './merge.mjs';
let opened;
export function access(scope, edit) {
  opened ??= new Promise((resolve,reject)=>{
    const req=indexedDB.open('gplx-progress-v2',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('profiles');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  });
  return opened.then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction('profiles',edit?'readwrite':'readonly');
    const store=tx.objectStore('profiles'), req=store.get(scope);
    let row;
    req.onsuccess=()=>{
      row=req.result ?? {doc:emptyDoc(),base:emptyDoc(),revision:0,serial:0};
      try {
        if(edit && edit(row)!==false){row.serial++;store.put(row,scope);}
      } catch(error){tx.abort();reject(error);}
    };
    tx.onabort=()=>reject(tx.error || Error('Không lưu được dữ liệu trên máy.'));
    tx.oncomplete=()=>resolve(row);
  }));
}
