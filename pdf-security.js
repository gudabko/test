import { PDFDocument, PDFDict, PDFArray, PDFName, PDFRef, PDFStream, PDFInvalidObject } from 'pdf-lib';

// Conservative policy: static PDFs only. This is not a malware scanner.
const blockedKeys=new Set(['JS','JavaScript','AA','OpenAction','EmbeddedFiles','EmbeddedFile','EF','AF','XFA','AcroForm','RichMedia','RichMediaContent','RichMediaSettings','3D','3DD','Launch','SubmitForm','ImportData','GoToR','GoToE','Rendition','Collection','Perms','ByteRange','Encrypt','F','FFilter','FDecodeParms','Alternates']);
const blockedNames=new Set(['JavaScript','Launch','EmbeddedFile','Filespec','FileAttachment','RichMedia','Movie','Sound','Screen','3D','Rendition','SubmitForm','ImportData','GoToR','GoToE','URI','Hide','SetOCGState','Named','ResetForm','Sig','XFA']);
const metadataKeys=new Set(['Metadata','PieceInfo','LastModified']);
const MAX_OBJECTS=20000,MAX_NODES=200000,MAX_DEPTH=80,MAX_PAGES=500;
class PolicyError extends Error {}
function reject(reason){throw new PolicyError(reason);}
function inspect(doc,strip){
 const context=doc.context,objects=context.enumerateIndirectObjects();
 if(doc.isEncrypted||context.trailerInfo.Encrypt)reject('Zašifrované PDF nie je povolené.');
 if(objects.length>MAX_OBJECTS)reject('PDF obsahuje príliš veľa objektov.');
 const visited=new Set();let nodes=0;
 function walk(obj,depth){
  if(depth>MAX_DEPTH||++nodes>MAX_NODES)reject('PDF má príliš zložitú štruktúru.');
  if(obj instanceof PDFRef)return; // All indirect objects are independently inspected below.
  if(obj instanceof PDFInvalidObject)reject('PDF obsahuje neplatný objekt.');
  if(obj instanceof PDFName){if(blockedNames.has(obj.decodeText()))reject('PDF obsahuje nepovolený aktívny prvok.');return;}
  if(visited.has(obj))return;
  visited.add(obj);
  if(obj instanceof PDFStream){walk(obj.dict,depth+1);return;}
  if(obj instanceof PDFArray){for(let i=0;i<obj.size();i++)walk(obj.get(i),depth+1);return;}
  if(obj instanceof PDFDict){
   for(const [key,value] of obj.entries()){
    const name=key.decodeText();
    if(blockedKeys.has(name))reject('PDF obsahuje nepovolený aktívny prvok alebo externý súbor.');
    walk(value,depth+1);
    if(strip&&metadataKeys.has(name)){obj.delete(key);}
   }
   // Reject all action dictionaries and all annotations, including hyperlinks/forms.
   const action=obj.lookup(PDFName.of('S'));
   const type=obj.lookup(PDFName.of('Type'));
   if(type instanceof PDFName&&type.decodeText()==='Action')reject('PDF obsahuje automatickú akciu.');
   if(action instanceof PDFName&&blockedNames.has(action.decodeText()))reject('PDF obsahuje nepovolenú akciu.');
   if(obj.has(PDFName.of('Annots')))reject('PDF s anotáciami alebo odkazmi nie je povolené. Exportujte statickú verziu.');
  }
 }
 for(const [,obj] of objects)walk(obj,0);
 const count=doc.getPageCount();
 if(count<1||count>MAX_PAGES)reject('PDF musí obsahovať 1 až 500 strán.');
}
export async function sanitizePdf(bytes,maxBytes){
 try{
  const opts={ignoreEncryption:false,throwOnInvalidObject:true,updateMetadata:false};
  const source=await PDFDocument.load(bytes,opts);
  inspect(source,true);
  // Copy only page trees and their resources into a fresh PDF; omit source catalog,
  // document information, outlines, attachments and unrelated indirect objects.
  const clean=await PDFDocument.create({updateMetadata:false});
  const pages=await clean.copyPages(source,source.getPageIndices());
  for(const page of pages)clean.addPage(page);
  inspect(clean,true);
  const output=await clean.save({useObjectStreams:false,addDefaultPage:false,updateFieldAppearances:false});
  if(!output.length||output.length>maxBytes)reject('PDF po spracovaní prekračuje povolenú veľkosť.');
  return {ok:true,bytes:output};
 }catch(error){
  return {ok:false,reason:error instanceof PolicyError?error.message:'PDF sa nepodarilo bezpečne spracovať. Môže byť poškodené, zašifrované alebo nepodporované.'};
 }
}
