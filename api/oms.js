import { staffWorkflow } from '../src/lib/staffRoles.js'
import { staffWorkspace } from '../server/staffWorkspaces.js'
import { hrAttendance } from '../server/hrAttendance.js'
import { fulfillment, isFulfillmentAction } from '../server/fulfillment.js'
import {poReview} from '../server/poReview.js'
import { dailySheetAuto } from '../server/dailySheetAuto.js'
import { personalDailySheet } from '../server/personalDailySheet.js'
import {accountAction,accountColumns} from '../server/accountActions.js'
import passwordTools from '../server/accountPassword.cjs'
import { createClient } from '@supabase/supabase-js'
import { createHmac, timingSafeEqual } from 'node:crypto'
import desktopSyncToken from '../server/desktopSyncToken.cjs'

const key=process.env.SUPABASE_SERVICE_ROLE_KEY
const url=process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
const baseDb=key&&url?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):null
const cookieName='nizamia_backend_session'
const sign=payload=>createHmac('sha256',key).update(payload).digest('base64url')
const readCookie=req=>String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1)
const session=async req=>{
 const token=readCookie(req)
 if(!token)return null
 const [payload,mac]=token.split('.')
 if(!payload||!mac)return null
 const expected=sign(payload)
 if(mac.length!==expected.length||!timingSafeEqual(Buffer.from(mac),Buffer.from(expected)))return null
 let info;try{info=JSON.parse(Buffer.from(payload,'base64url').toString())}catch{return null}
 if(typeof info?.id!=='string'||!info.id||!Number.isSafeInteger(info.exp)||Date.now()>=info.exp)return null
 const {data,error}=await baseDb.from('users').select('id,username,email,role,role_id,is_active,is_restricted,deleted_at').eq('id',info.id).maybeSingle()
 if(error||!data||data.is_active===false||data.is_restricted===true||data.deleted_at)return null
 return {...data,channel:info.channel==='Mac'?'Mac':'Web',expires:info.exp}
}
const err=(res,code,message)=>res.status(code).json({error:message})
const tables={addresses:'buyer_addresses',contacts:'buyer_contacts',snapshots:'parcel_invoice_snapshots',testing_orders:'testing_orders',testing_requirements:'testing_requirements',costing_batches:'costing_batches',costing_sheets:'costing_sheets',costing_sheet_versions:'costing_sheet_versions',parcel_status_history:'parcel_status_history',pp_meetings:'pp_meetings',proforma_invoices:'proforma_invoices',proforma_invoice_revisions:'proforma_invoice_revisions'}
export default async function handler(req,res){
 let db=baseDb
 res.setHeader('Cache-Control','no-store')
 if(!db)return err(res,503,'Backend Supabase configuration missing')
 if(!['POST','GET'].includes(req.method))return err(res,405,'Method not allowed')
 const action=req.method==='GET'?req.query.action:req.body?.action
 if(action==='login'&&req.method==='POST'){
   const identifier=String(req.body?.identifier||'').trim().slice(0,320)
   const password=String(req.body?.password||'')
   if(!identifier||!password)return err(res,400,'Credentials required')
   const field=identifier.includes('@')?'email':'username'
   const {data,error}=await db.from('users').select('id,username,email,role,role_id,password_hash,is_active,is_restricted').eq(field,field==='email'?identifier.toLowerCase():identifier).maybeSingle()
   if(error)return err(res,503,'Account lookup is temporarily unavailable.')
   if(!data||data.is_active===false||data.is_restricted===true)return err(res,401,'Invalid username/email or password.')
   if(!await passwordTools.verifyPassword(password,data.password_hash))return err(res,401,'Invalid username/email or password.')
   if(process.env.ACCOUNT_PASSWORD_UPGRADE_ENABLED==='true'&&!/^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/.test(data.password_hash)){
     const hash=await passwordTools.hashPassword(password)
     const {error:upgradeError}=await db.from('users').update({password_hash:hash}).eq('id',data.id).eq('password_hash',data.password_hash)
     if(upgradeError)return err(res,503,'Login temporarily unavailable')
   }
   const workflow = staffWorkflow(data.role)
   const payload=Buffer.from(JSON.stringify({id:data.id,channel:req.body?.desktopEnrollment===true?'Mac':'Web',exp:Date.now()+8*60*60*1000})).toString('base64url')
   res.setHeader('Set-Cookie',cookieName+'='+payload+'.'+sign(payload)+'; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=28800')
   if(workflow && req.body?.desktopEnrollment===true)
     return res.json({ok:true,desktopUser:{id:data.id,username:data.username,email:data.email,
       displayName:data.username||data.email,role:data.role,role_id:data.role_id,is_active:true,permissions:{}}})
   if(req.body?.desktopEnrollment===true){
     let permissions=null
     if(data.role!=='admin'&&data.role_id){const {data:rows,error:permissionError}=await db.from('permissions').select('module,can_view,can_create,can_edit,can_delete').eq('role_id',data.role_id);if(permissionError)return err(res,503,'Permissions unavailable');permissions=Object.fromEntries((rows||[]).map(row=>[row.module,{view:!!row.can_view,create:!!row.can_create,edit:!!row.can_edit,delete:!!row.can_delete}]))}
     const snapshotPayload=Buffer.from(JSON.stringify({id:data.id,scope:'desktop-snapshot',exp:Date.now()+8*60*60*1000})).toString('base64url')
     const snapshotToken=snapshotPayload+'.'+createHmac('sha256',key).update('desktop-snapshot:'+snapshotPayload).digest('base64url')
     return res.json({ok:true,desktopSnapshotToken:snapshotToken,
       ...(process.env.DESKTOP_OFFLINE_SYNC_ENABLED==='true'?{desktopSyncToken:desktopSyncToken.issueDesktopSyncToken(key,data.id)}:{}),desktopUser:{id:data.id,username:data.username,email:data.email,displayName:data.username||data.email,role:data.role,role_id:data.role_id,is_active:true,permissions}})
   }
   return res.json(workflow ? {ok:true,user:{id:data.id,username:data.username,email:data.email,role:data.role,role_id:data.role_id}} : {ok:true})
 }
 const proof=()=>createHmac('sha256',key).update('audit-proof:'+readCookie(req)).digest('hex')
 if(action==='logout'&&req.method==='POST'){
   if(readCookie(req)){
     const {error}=await db.rpc('close_edit_session',{proof:proof()})
     if(error)return err(res,503,'Could not close the session. Please retry.')
   }
   res.setHeader('Set-Cookie',cookieName+'=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0')
   return res.json({ok:true})
 }
 let user=await session(req)
 if(!user && action==='personalDailySheet'){
   const token=String(req.headers.authorization||'').match(/^Bearer (\S+)$/i)?.[1]
   const claim=desktopSyncToken.verifyDesktopSyncToken(key,token)
   if(claim){
     const {data,error}=await db.from('users').select('id,role,is_active,is_restricted,deleted_at').eq('id',claim.userId).maybeSingle()
     if(!error&&data&&data.is_active!==false&&!data.is_restricted&&!data.deleted_at)user={...data,channel:'Mac'}
   }
 }
 if(!user)return err(res,401,'Please sign in again to access buyer details')
 db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{'x-nzos-actor':user.id,'x-nzos-source':user.channel}}})
 if(action==='hrAttendance')return hrAttendance(req,res,db,user)
 if(action==='personalDailySheet')return personalDailySheet(req,res,db,user)
 if(action==='dailySheetAuto')return dailySheetAuto(req,res,db,user,staffWorkflow(user.role) ? () => false : hasGrant)
 if(staffWorkflow(user.role))return staffWorkspace(req,res,db,user,action)
 if(action==='samplingChanges'&&req.method==='POST'){
   if(!await hasGrant('sampling','view'))return err(res,403,'Sampling access required')
   const after=req.body.after
   if(after!==null&&(!Number.isSafeInteger(after)||after<0))return err(res,400,'Invalid checkpoint')
   const {data,error}=await db.rpc('nzos_sampling_keys',{after_revision:after})
   if(error)return err(res,503,'Sampling refresh unavailable')
   // Only return IDs from Sampling. Related tables are invalidated by name, without disclosing their records.
   const changes=data.changes.filter(([t])=>['samples','sample_comments'].includes(t))
   return res.json({...data,changes,refreshRelated:data.changes.some(([t])=>!['samples','sample_comments'].includes(t))})
 }
 if(action==='notificationReads'){
   if(req.method!=='POST')return err(res,405,'Method not allowed')
   if(req.body?.userId!==user.id)return err(res,403,'Session changed')
   const ids=req.body?.ids
   if(!Array.isArray(ids)||ids.length>500||ids.some(id=>typeof id!=='string'||!id||id.length>512))
     return err(res,400,'Invalid notification IDs')
   if(ids.length){
     const rows=[...new Set(ids)].map(event_id=>({user_id:user.id,event_id}))
     const {error}=await db.from('notification_reads').upsert(rows,{onConflict:'user_id,event_id',ignoreDuplicates:true})
     if(error)return err(res,503,'Could not sync read notifications')
   }
   const reads=[]
   for(let offset=0;;offset+=500){
     const {data,error}=await db.from('notification_reads').select('event_id').eq('user_id',user.id).order('event_id').range(offset,offset+499)
     if(error)return err(res,503,'Could not load read notifications')
     reads.push(...data.map(row=>row.event_id))
     if(data.length<500)break
   }
   return res.json({ids:reads})
 }
 if(action==='editSession' && req.method==='POST'){
   const token=proof()
   const {error}=await db.rpc('open_edit_session',{actor:user.id,proof:token,expiry:new Date(user.expires).toISOString()})
   return error?err(res,503,'Could not verify the editor'):res.json({token})
 }
 if(action==='session'||action==='accountProfile'){
   const {data,error}=await db.from('users').select(accountColumns).eq('id',user.id).maybeSingle()
   return error||!data?err(res,503,'Account unavailable'):res.json({ok:true,user:data})
 }
 if(isFulfillmentAction(action))return fulfillment(req,res,db,user,action)
 if(['setPOStage','deletePORecords','readPOHistory','savePurchaseOrder','readPOPage','assignedPOReviews','poApprovers','requestPOReview','approveAssignedPO'].includes(action))return poReview(req,res,db,user,action)
 if(['accountRoleRights','accountSaveRights','accountHistory','accountDelete','accountDirectory','accountRoles','accountList','accountCreate','accountPassword','accountActive','accountRestriction','accountRole'].includes(action))
   return accountAction(req,res,db,user,action)
 if(['listCostings','saveCosting','costingHistory','listCostingBatches','saveCostingBatch','assignCostingBatch'].includes(action)){
   const admin=String(user.role||'').toLowerCase()==='admin'
   let canView=admin,canEdit=admin
   if(!admin&&user.role_id){
     const {data:perms,error:pe}=await db.from('permissions').select('can_view,can_create,can_edit').eq('role_id',user.role_id).eq('module','features/costing').maybeSingle()
     if(pe)return err(res,500,'Cannot check feature permissions')
     canView=!!perms?.can_view;canEdit=!!perms?.[(action==='saveCostingBatch'||action==='previewProformaNumber'||(['saveCosting','saveProforma'].includes(action)&&!req.body?.id))?'can_create':'can_edit']
   }
   if(!canView)return err(res,403,'Features access required')
   if(action==='listCostings'&&req.method==='GET'){
     const {data,error}=await db.from('costing_sheets').select('*').order('updated_at',{ascending:false}).limit(500)
     return error?err(res,500,'Could not load costings'):res.json({costings:data||[]})
   }
   if(action==='costingHistory'&&req.method==='GET'){
     const id=String(req.query.id||'')
     if(!/^[0-9a-f-]{36}$/i.test(id))return err(res,400,'Invalid costing ID')
     const {data,error}=await db.from('costing_sheet_versions').select('version,document,created_at').eq('costing_id',id).order('version',{ascending:false})
     return error?err(res,500,'Could not load costing history'):res.json({history:data||[]})
   }
   if(action==='listCostingBatches'&&req.method==='GET'){
     const {data,error}=await db.from('costing_batches').select('id,name,created_at').order('created_at',{ascending:false})
     return error?err(res,500,'Could not load costing batches'):res.json({batches:data||[]})
   }
   if(action==='saveCostingBatch'&&req.method==='POST'){
     if(!canEdit)return err(res,403,'Costing editing access required')
     const name=String(req.body?.name||'').trim().slice(0,120)
     if(!name)return err(res,400,'Batch name is required')
     const {data,error}=await db.from('costing_batches').insert({name}).select('id,name,created_at').single()
     return error?err(res,400,'Could not create batch (name may already exist)'):res.json({batch:data})
   }
   if(action==='assignCostingBatch'&&req.method==='POST'){
     if(!canEdit)return err(res,403,'Costing editing access required')
     const ids=req.body?.ids,batchId=req.body?.batch_id||null
     if(!Array.isArray(ids)||!ids.length||ids.length>500||ids.some(id=>typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)))return err(res,400,'Invalid costing selection')
     if(batchId&&(!/^[0-9a-f-]{36}$/i.test(batchId)))return err(res,400,'Invalid batch')
     if(batchId){const {data,error}=await db.from('costing_batches').select('id').eq('id',batchId).maybeSingle();if(error||!data)return err(res,400,'Batch not found')}
     const {data,error}=await db.from('costing_sheets').update({batch_id:batchId}).in('id',ids).select('id')
     return error?err(res,500,'Could not assign costing batch'):data.length!==ids.length?err(res,409,'Some costings could not be updated'):res.json({updated:data.length})
   }
   if(!canEdit)return err(res,403,'Costing editing access required')
   if(action==='saveCosting'&&req.method==='POST'){
     const input=req.body||{},document=input.document
     if(!document||typeof document!=='object'||Array.isArray(document)||JSON.stringify(document).length>120000)return err(res,400,'Invalid costing document')
     if(!['woven','knits'].includes(document.type))return err(res,400,'Invalid costing type')
     const customer=String(document.customer||'').trim().slice(0,240)
     if(!customer)return err(res,400,'Customer required')
     const buyerId=input.buyer_id||null,style=String(document.style||'').slice(0,240)
     if(input.id){
       const id=String(input.id)
       if(!/^[0-9a-f-]{36}$/i.test(id)||!Number.isInteger(input.expected_version)||input.expected_version<1)return err(res,400,'Invalid costing revision')
       const {data,error}=await db.rpc('save_costing_revision',{p_id:id,p_expected_version:input.expected_version,p_customer:customer,p_buyer_id:buyerId,p_style:style,p_document:document})
       return error?err(res,409,'Could not save revision; reload and try again'):res.json({costing:data})
     }
     const {data,error}=await db.from('costing_sheets').insert({type:document.type,customer,buyer_id:buyerId,style,document}).select('*').single()
     return error?err(res,500,'Could not create costing'):res.json({costing:data})
   }
   return err(res,405,'Method not allowed')
 }

 if(['listProformas','saveProforma','transitionProforma','getProforma','previewProformaNumber'].includes(action)){
   const admin=String(user.role||'').toLowerCase()==='admin'
   let canView=admin,canEdit=admin
   if(!admin&&user.role_id){
     const {data:perms,error:pe}=await db.from('permissions').select('can_view,can_create,can_edit').eq('role_id',user.role_id).eq('module','reports').maybeSingle()
     if(pe)return err(res,500,'Cannot check report permissions')
     canView=!!perms?.can_view;canEdit=!!perms?.[(action==='saveCostingBatch'||action==='previewProformaNumber'||(['saveCosting','saveProforma'].includes(action)&&!req.body?.id))?'can_create':'can_edit']
   }

   if(!canView)return err(res,403,'Reports access required')
   if(action==='listProformas'&&req.method==='GET'){
     const {data,error}=await db.from('proforma_invoices').select('id,pi_number,buyer_id,status,revision,created_at,updated_at,issued_at,accepted_at,acceptance_email_from,acceptance_email_date').order('updated_at',{ascending:false}).limit(200)
     return error?err(res,500,'Could not load invoices'):res.json({invoices:data||[]})
   }
   if(action==='getProforma'&&req.method==='GET'){
     const id=String(req.query.id||'')
     if(!/^[0-9a-f-]{36}$/i.test(id))return err(res,400,'Invalid invoice ID')
     const {data,error}=await db.from('proforma_invoices').select('*').eq('id',id).maybeSingle()
     if(error||!data)return err(res,404,'Invoice not found')
     const {data:history}=await db.from('proforma_invoice_revisions').select('revision,action,actor_id,created_at').eq('invoice_id',id).order('revision',{ascending:false})
     return res.json({invoice:data,history:history||[]})
   }
   if(!canEdit)return err(res,403,'Report editing access required')
   if(action==='previewProformaNumber'&&req.method==='POST'){
     const jobs=[...new Set((req.body?.jobs||[]).map(j=>String(j||'').trim()).filter(Boolean))]
     if(jobs.length>500)return err(res,400,'Too many jobs')
     const jobPart=(jobs.length===1?jobs[0]:jobs.length>1?'MULTI':'PREORDER').replace(/[^A-Za-z0-9-]/g,'').slice(0,40)
     const {data:generated,error:sequenceError}=await db.rpc('allocate_proforma_number')
     if(sequenceError)return err(res,500,'Could not allocate PI number')
     return res.json({number:'PI-'+jobPart+'-'+String(generated).split('-').pop()})
   }
   if(action==='saveProforma'&&req.method==='POST'){
     const input=req.body||{}
     let number=String(input.piNumber||'').trim().slice(0,80)
     const snapshot=input.snapshot
     if(!snapshot||typeof snapshot!=='object'||Array.isArray(snapshot))return err(res,400,'Invoice details required')
     if(!input.id){
       const jobs=[...new Set((snapshot.lines||[]).map(l=>String(l.job_number||'').trim()).filter(Boolean))]
       const jobPart=(jobs.length===1?jobs[0]:jobs.length>1?'MULTI':'PREORDER').replace(/[^A-Za-z0-9-]/g,'').slice(0,40)
       if(!number.startsWith('PI-'+jobPart+'-')||!/^[0-9]+$/.test(number.slice(('PI-'+jobPart+'-').length))){
         const {data:generated,error:sequenceError}=await db.rpc('allocate_proforma_number')
         if(sequenceError)return err(res,500,'Could not allocate PI number')
         number='PI-'+jobPart+'-'+String(generated).split('-').pop()
       }
     }
     if(!number)return err(res,400,'PI number required')
     snapshot.form={...snapshot.form,number}
     if(JSON.stringify(snapshot).length>150000)return err(res,413,'Invoice too large')
     if(!snapshot.buyer?.id||!Array.isArray(snapshot.lines)||!snapshot.lines.length||snapshot.lines.length>500)return err(res,400,'Customer and order lines required')
     if(!snapshot.form?.paymentTerms||!snapshot.form?.shipmentDate||!snapshot.form?.terms)return err(res,400,'Commercial terms and shipment date required')
     if(snapshot.lines.some(l=>!Number.isFinite(Number(l.total_qty))||Number(l.total_qty)<=0||!Number.isFinite(Number(l.total_value_usd))||Number(l.total_value_usd)<0))return err(res,400,'Invalid line quantities or values')
     if(!input.id){
       const {data,error}=await db.from('proforma_invoices').insert({pi_number:number,buyer_id:snapshot.buyer.id,snapshot,status:'draft',created_by:user.id,updated_by:user.id}).select('*').single()
       if(error)return err(res,error.code==='23505'?409:500,error.code==='23505'?'PI number already exists':'Could not save invoice')
       return res.json({invoice:data})
     }
     const id=String(input.id)
     const {data:existing,error:readError}=await db.from('proforma_invoices').select('*').eq('id',id).maybeSingle()
     if(readError||!existing)return err(res,404,'Invoice not found')
     if(existing.status!=='draft')return err(res,409,'Issued invoices are locked. Create a new revision or cancel and reissue.')
     if(Number(input.revision)!==existing.revision)return err(res,409,'Invoice changed in another session. Reload before editing.')
     const next=existing.revision+1
     const {data,error}=await db.from('proforma_invoices').update({pi_number:number,buyer_id:snapshot.buyer.id,snapshot,revision:next,updated_by:user.id,updated_at:new Date().toISOString()}).eq('id',id).eq('revision',existing.revision).eq('status','draft').select('*').maybeSingle()
     if(error||!data)return err(res,409,'Invoice was changed or number is already in use')
     return res.json({invoice:data})
   }
   if(action==='transitionProforma'&&req.method==='POST'){
     const {id,revision,status,emailFrom,emailDate,emailReference}=req.body||{}
     if(!['issued','accepted','cancelled'].includes(status))return err(res,400,'Invalid status')
     const {data:existing,error:readError}=await db.from('proforma_invoices').select('*').eq('id',id).maybeSingle()
     if(readError||!existing)return err(res,404,'Invoice not found')
     if(Number(revision)!==existing.revision)return err(res,409,'Invoice changed. Reload first.')
     if(!((existing.status==='draft'&&status==='issued')||(existing.status==='issued'&&['accepted','cancelled'].includes(status))))return err(res,409,'Invalid invoice status transition')
     if(status==='accepted'&&(!String(emailFrom||'').trim()||!emailDate||!String(emailReference||'').trim()))return err(res,400,'Record sender, date and email reference for acceptance')
     const next=existing.revision+1
     const patch={status,revision:next,updated_by:user.id,updated_at:new Date().toISOString(),...(status==='issued'?{issued_at:new Date().toISOString()}:{}),...(status==='accepted'?{accepted_at:new Date().toISOString(),acceptance_email_from:String(emailFrom).slice(0,320),acceptance_email_date:emailDate,acceptance_email_reference:String(emailReference).slice(0,1000)}:{}),...(status==='cancelled'?{cancelled_at:new Date().toISOString()}: {})}
     const {data,error}=await db.from('proforma_invoices').update(patch).eq('id',id).eq('revision',existing.revision).eq('status',existing.status).select('*').maybeSingle()
     if(error||!data)return err(res,409,'Invoice status changed elsewhere')
     return res.json({invoice:data})
   }
   return err(res,405,'Method not allowed')
 }
 if(action==='globalSearch'&&req.method==='GET'){
   const q=String(req.query.q||'').trim().slice(0,100)
   if(q.length<2)return res.json({results:[]})
   const safe=q.replace(/[%,()]/g,' ').trim()
   if(!safe)return res.json({results:[]})
   const like='%'+safe+'%'
   const sources=[
     {table:'orders',category:'Orders',module:'orders',fields:'id,job_number,style_number,po_number,buyer_name,description,factory_ref,brand_name,store_name,notes',match:["job_number","style_number","po_number","buyer_name","description","factory_ref","brand_name","store_name","notes"],ref:'job_number',label:'style_number',path:'/orders'},
     {table:'jobs',category:'Jobs',module:'orders',fields:'id,job_number,season,notes',match:["job_number","season","notes"],ref:'job_number',label:'season',path:'/orders'},
     {table:'order_queues',category:'Order queues',module:'orders',fields:'id,q_number,label,color_name,notes,order_id',match:["q_number","label","color_name","notes"],ref:'q_number',label:'label',path:'/orders'},
     {table:'buyers',category:'Buyers',module:'buyers',fields:'id,name,contact_person,email,phone,country,notes',match:["name","contact_person","email","phone","country","notes"],ref:'name',label:'contact_person',path:'/buyers'},
     {table:'buyer_contacts',category:'Buyer contacts',module:'buyers',fields:'id,buyer_id,name,designation,department,email,phone',match:["name","designation","department","email","phone"],ref:'name',label:'designation',path:'/buyers'},
     {table:'buyer_addresses',category:'Buyer addresses',module:'buyers',fields:'id,buyer_id,label,recipient,address_line1,city,country',match:["label","recipient","address_line1","city","country"],ref:'label',label:'city',path:'/buyers'},
     {table:'suppliers',category:'Suppliers',module:'suppliers',fields:'id,name,category,contact_person,email,phone,notes',match:["name","category","contact_person","email","phone","notes"],ref:'name',label:'category',path:'/suppliers'},
     {table:'samples',category:'Sampling',module:'sampling',fields:'id,sample_number,order_id',match:["sample_number"],ref:'sample_number',label:'sample_number',path:'/sampling'},
     {table:'sample_comments',category:'Sampling comments',module:'sampling',fields:'id,sam_number,comment_text,root_sample_id',match:["sam_number","comment_text"],ref:'sam_number',label:'comment_text',path:'/sampling'},
     {table:'sample_logs',category:'Sampling history',module:'sampling',fields:'id,sam_number,event_type,notes,root_sample_id',match:["sam_number","event_type","notes"],ref:'sam_number',label:'event_type',path:'/sampling'},
     {table:'purchase_orders',category:'Purchasing',module:'purchasing',fields:'id,po_number,order_id,status',match:["po_number"],ref:'po_number',label:'status',path:'/purchasing'},
     {table:'purchase_order_items',category:'PO line items',module:'purchasing',fields:'id,po_id,description,specification',match:["description","specification"],ref:'description',label:'specification',path:'/purchasing'},
     {table:'work_orders',category:'Work orders',module:'purchasing',fields:'id,wo_number,order_id,factory_ref,notes',match:["wo_number","factory_ref","notes"],ref:'wo_number',label:'factory_ref',path:'/purchasing'},
     {table:'work_order_items',category:'Work order items',module:'purchasing',fields:'id,wo_id,process_name,dept_info',match:["process_name","dept_info"],ref:'process_name',label:'dept_info',path:'/purchasing'},
     {table:'testing_orders',category:'Testing orders',module:'purchasing',fields:'id,order_number,notes',match:["order_number","notes"],ref:'order_number',label:'notes',path:'/purchasing'},
     {table:'testing_requirements',category:'Testing requirements',module:'purchasing',fields:'id,order_id,item_name,specification,test_name',match:["item_name","specification","test_name"],ref:'item_name',label:'test_name',path:'/purchasing'},
     {table:'bom_items',category:'BOM materials',module:'orders',fields:'id,order_id,name,category,specification,notes',match:["name","category","specification","notes"],ref:'name',label:'specification',path:'/orders'},
     {table:'washing',category:'Washing',module:'orders',fields:'id,order_id,color_name,wash_type,wash_ref,notes',match:["color_name","wash_type","wash_ref","notes"],ref:'wash_ref',label:'wash_type',path:'/orders'},
     {table:'embellishments',category:'Embellishments',module:'orders',fields:'id,order_id,description,technique,placement,artwork_ref,notes',match:["description","technique","placement","artwork_ref","notes"],ref:'artwork_ref',label:'description',path:'/orders'},
     {table:'fitting_blocks',category:'Fitting blocks',module:'orders',fields:'id,order_id,block_name,spec_code',match:["block_name","spec_code"],ref:'spec_code',label:'block_name',path:'/orders'},
     {table:'order_processes',category:'Order processes',module:'orders',fields:'id,order_id,process_name',match:["process_name"],ref:'process_name',label:'process_name',path:'/orders'},
     {table:'finishing_packs',category:'Packing',module:'orders',fields:'id,order_id,pack_name,pack_type',match:["pack_name","pack_type"],ref:'pack_name',label:'pack_type',path:'/orders'},
     {table:'production_batches',category:'Production batches',module:'production',fields:'id,name',match:["name"],ref:'name',label:'name',path:'/production'},
     {table:'production_daily_entries',category:'Production entries',module:'production',fields:'id,order_id,job_number,buyer_name,style_number,po_number,department,movement',match:["job_number","buyer_name","style_number","po_number","department","movement"],ref:'job_number',label:'department',path:'/production'},
     {table:'shipping_bookings',category:'Bookings',module:'shipping',fields:'id,booking_no,status,notes',match:["booking_no","status","notes"],ref:'booking_no',label:'status',path:'/shipping'},
     {table:'shipments',category:'Shipments',module:'shipping',fields:'id,shipment_no,container_no,booking_ref,gate_pass_no,delivery_challan_no,gd_no,hbl_hawb_no,fi_no,lc_no,notes',match:["shipment_no","container_no","booking_ref","gate_pass_no","delivery_challan_no","gd_no","hbl_hawb_no","fi_no","lc_no","notes"],ref:'shipment_no',label:'container_no',path:'/shipping'},
     {table:'parcels',category:'Parcels',module:'parcels',fields:'id,tracking_no,courier,notes',match:["tracking_no","courier","notes"],ref:'tracking_no',label:'courier',path:'/parcels'},
     {table:'app_tasks',category:'Tasks',module:'tasks',fields:'id,title,description,status,related_record',match:["title","description","status","related_record"],ref:'title',label:'description',path:'/tasks'},
     {table:'app_task_comments',category:'Task comments',module:'tasks',fields:'id,task_id,body',match:["body"],ref:'body',label:'body',path:'/tasks'},
     {table:'library_items',category:'Library items',module:'library',fields:'id,name,category,description,composition,colour,notes',match:["name","category","description","composition","colour","notes"],ref:'name',label:'category',path:'/library'},
     {table:'bom_presets',category:'BOM presets',module:'library',fields:'id,name,description',match:["name","description"],ref:'name',label:'description',path:'/library'},
     {table:'size_group_templates',category:'Size templates',module:'library',fields:'id,name,buyer_name',match:["name","buyer_name"],ref:'name',label:'buyer_name',path:'/library'},
     {table:'pp_meetings',category:'PP meetings',module:'reports/pp-meeting',fields:'id,order_id,ppm_number,status,decision',match:["ppm_number","status","decision"],ref:'ppm_number',label:'status',path:'/reports/pp-meeting'},
     {table:'feature_certificates',category:'Certificates',module:'features',fields:'id,certificate,certificate_number',match:["certificate","certificate_number"],ref:'certificate',label:'certificate_number',path:'/features'},
     {table:'document_numbering',category:'Document numbering',module:'settings',fields:'id,doc_type,prefix,label,pattern',match:["doc_type","prefix","label","pattern"],ref:'label',label:'prefix',path:'/settings'},
     {table:'uoms',category:'Units of measure',module:'settings',fields:'id,name,short_name,type',match:["name","short_name","type"],ref:'name',label:'short_name',path:'/settings'},
     {table:'roles',category:'Roles',module:'settings',fields:'id,name',match:["name"],ref:'name',label:'name',path:'/settings/users'}
   ]
   const allowed=new Set();
   if(String(user.role||'').toLowerCase()==='admin')sources.forEach(src=>allowed.add(src.category))
   else {
     const {data:permissions,error:permError}=user.role_id?await db.from('permissions').select('module,can_view').eq('role_id',user.role_id):{data:[],error:null}
     if(permError)return err(res,500,'Search permissions unavailable')
     const permitted=new Set((permissions||[]).filter(p=>p.can_view).map(p=>p.module))
     const legacy=user.role==='merchandiser'&&!user.role_id
     for(const src of sources){const mod=src.module;if(mod==='settings')continue;if(permitted.has(mod)||(legacy&&['orders','purchasing','buyers','suppliers','sampling','parcels','shipping','library','reports','tasks'].includes(mod)))allowed.add(src.category)}
   }
   const out=await Promise.all(sources.filter(src=>allowed.has(src.category)).map(async src=>{
     const restrictedPO=user.role!=='admin'&&src.table==='purchase_orders'
     const restrictedLine=user.role!=='admin'&&src.table==='purchase_order_items'
     const fields=restrictedPO?'id,po_number,status':restrictedLine?'id,description':src.fields
     const match=restrictedLine?['description']:src.match
     const query=db.from(src.table).select(fields).or(match.map(f=>f+'.ilike.'+like).join(',')).limit(5)
     const {data,error}=await query
     if(error)return {category:src.category,error:true,items:[]}
     return {category:src.category,module:src.module,items:(data||[]).map(row=>({id:row.id,reference:String(row[src.ref]||''),detail:String(row[src.label]||'').slice(0,160),path:src.path,orderId:row.order_id||null,taskId:row.task_id||null,buyerId:row.buyer_id||null,rootSampleId:row.root_sample_id||null,score:String(row[src.ref]||'').toLowerCase()===q.toLowerCase()?0:1}))}
   }))
   const results=out.flatMap(x=>x.items.flatMap(item=>x.category==='Sampling'?[{...item,category:x.category,module:x.module},{...item,module:x.module,category:'Sampling PDFs',documentType:'sampling-program',detail:'Generate and open sampling program PDF'}]:x.category==='Purchasing'?[{...item,category:x.category,module:x.module},{...item,module:x.module,category:'Purchase Order PDFs',documentType:'purchase-order',detail:'Generate and open supplier purchase order PDF'}]:[{...item,category:x.category,module:x.module}]))
   return res.json({results:results.sort((a,b)=>a.score-b.score).slice(0,90),partial:out.some(x=>x.error)})
 }
 if (typeof action === 'string' && action.startsWith('ppm') && user.role !== 'admin') {
   if (!user.role_id) return err(res,403,'PP Meeting access required')
   const {data:grant,error}=await db.from('permissions').select('can_view,can_create,can_edit,can_delete')
     .eq('role_id',user.role_id).eq('module','reports/pp-meeting').maybeSingle()
   if (error) return err(res,500,'Cannot check PP Meeting permissions')
   const actionGrant={ppmCreate:'can_create',ppmSave:'can_edit',ppmDelete:'can_delete',ppmAttachmentSave:'can_edit',ppmAttachmentUrl:'can_edit'}
   if (!grant?.can_view || (actionGrant[action] && !grant[actionGrant[action]])) return err(res,403,'PP Meeting access required')
 }
 if(action==='ppmList'&&req.method==='GET'){
   const orderId=String(req.query.orderId||'')
   let q=db.from('pp_meetings').select('*').order('created_at',{ascending:false}).limit(200)
   if(orderId)q=q.eq('order_id',orderId)
   const {data,error}=await q
   return error?err(res,500,'Could not load PP Meetings: '+error.message):res.json({data:data||[]})
 }
 if(action==='ppmCreate'&&req.method==='POST'){
   const orderId=String(req.body?.orderId||'')
   if(!/^[0-9a-f-]{36}$/i.test(orderId))return err(res,400,'Select a valid order')
   const {data:order}=await db.from('orders').select('id').eq('id',orderId).maybeSingle()
   if(!order)return err(res,404,'Order not found')
   const {data,error}=await db.from('pp_meetings').insert({order_id:orderId,created_by:null}).select().single()
   return error?err(res,500,'Could not create PP Meeting: '+error.message):res.json({data})
 }
 if(action==='ppmDelete'&&req.method==='POST'){
   const id=String(req.body?.id||'')
   if(!/^[0-9a-f-]{36}$/i.test(id))return err(res,400,'Invalid meeting')
   const {data:meeting,error:readError}=await db.from('pp_meetings').select('*').eq('id',id).maybeSingle()
   if(readError)return err(res,500,readError.message)
   if(!meeting)return err(res,404,'Meeting not found')
   const notes=Object.values(meeting.department_notes||{}).some(n=>n&&Object.values(n).some(v=>String(v||'').trim()))
   const populated=notes||Object.values(meeting.technical_checks||{}).some(Boolean)||meeting.fit_approved!==null||!!meeting.meeting_date||!!meeting.decision||!!String(meeting.outstanding_actions||'').trim()||!!meeting.attachment_path||meeting.status!=='Draft'
   if(populated)return err(res,409,'This meeting contains data and cannot be deleted. You can still edit it.')
   const {error}=await db.from('pp_meetings').delete().eq('id',id)
   return error?err(res,500,'Could not delete meeting: '+error.message):res.json({ok:true})
 }
 if(action==='ppmSave'&&req.method==='POST'){
   const id=String(req.body?.id||'')
   if(!/^[0-9a-f-]{36}$/i.test(id))return err(res,400,'Invalid meeting')
   const input=req.body?.data||{}
   const allowed=['meeting_date','status','decision','technical_checks','fit_approved','department_notes','outstanding_actions','signatures']
   const payload=Object.fromEntries(allowed.filter(k=>Object.prototype.hasOwnProperty.call(input,k)).map(k=>[k,input[k]]))
   if(!['Draft','Completed','Closed'].includes(payload.status))return err(res,400,'Invalid status')
   payload.updated_at=new Date().toISOString()
   const {data,error}=await db.from('pp_meetings').update(payload).eq('id',id).select().single()
   return error?err(res,500,'Could not save PP Meeting: '+error.message):res.json({data})
 }
 if(action==='ppmAttachmentUrl'&&req.method==='POST'){
   const id=String(req.body?.id||'')
   const extension=String(req.body?.extension||'').toLowerCase()
   const contentType=String(req.body?.contentType||'')
   if(!/^[0-9a-f-]{36}$/i.test(id)||!({pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png'}[extension]===contentType))return err(res,400,'Invalid attachment')
   const {data:meeting}=await db.from('pp_meetings').select('id').eq('id',id).maybeSingle()
   if(!meeting)return err(res,404,'Meeting not found')
   const path=id+'/'+Date.now()+'.'+extension
   const {data,error}=await db.storage.from('ppm-attachments').createSignedUploadUrl(path)
   return error?err(res,500,'Could not prepare upload'):res.json({path,token:data.token})
 }
 if(action==='ppmAttachmentSave'&&req.method==='POST'){
   const id=String(req.body?.id||''),path=String(req.body?.path||'')
   if(!/^[0-9a-f-]{36}$/i.test(id)||!path.startsWith(id+'/'))return err(res,400,'Invalid attachment')
   const {data,error}=await db.from('pp_meetings').update({attachment_path:path,updated_at:new Date().toISOString()}).eq('id',id).select().single()
   return error?err(res,500,'Could not save attachment'):res.json({data})
 }
 if(action==='ppmAttachmentView'&&req.method==='GET'){
   const id=String(req.query.id||'')
   const {data:meeting}=await db.from('pp_meetings').select('attachment_path').eq('id',id).maybeSingle()
   if(!meeting?.attachment_path)return err(res,404,'Attachment not found')
   const {data,error}=await db.storage.from('ppm-attachments').createSignedUrl(meeting.attachment_path,120)
   return error?err(res,500,'Could not open attachment'):res.json({url:data.signedUrl})
 }
 if(action==='backupProtected'&&req.method==='GET'){
   if(user.role!=='admin')return err(res,403,'Admin access required')
   const result={}
   for(const [type,table] of Object.entries({...tables,roles:'roles',permissions:'permissions',purchase_orders:'purchase_orders',purchase_order_items:'purchase_order_items',purchase_order_changelog:'purchase_order_changelog',po_approval_requests:'po_approval_requests'})){
     const primaryKey=table==='po_approval_requests'?'po_id':table==='parcel_invoice_snapshots'?'parcel_id':'id'
     const rows=[]
     let total
     do{
       const {data,error,count}=await db.from(table).select('*',{count:'exact'}).order(primaryKey).range(rows.length,rows.length+499)
       if(error||count===null||(total!==undefined&&total!==count)||(!data.length&&rows.length<count))return err(res,500,'Incomplete backup for '+type)
       total=count;rows.push(...data)
     }while(rows.length<total)
     result[table]=rows
   }
   return res.json({tables:result})
 }


 if(action==='restoreProtected'&&req.method==='POST'){
   if(user.role!=='admin')return err(res,403,'Admin access required')
   const table=String(req.body?.table||'')
   if(![...Object.values(tables),'roles','permissions','purchase_orders','purchase_order_items','purchase_order_changelog','po_approval_requests'].includes(table))return err(res,400,'Invalid protected table')
   const phase=req.body?.phase
   if(phase==='clear'){
     const {error}=await db.from(table).delete().not(table==='po_approval_requests'?'po_id':table==='parcel_invoice_snapshots'?'parcel_id':'id','is',null)
     return error?err(res,500,'Could not clear '+table+': '+error.message):res.json({ok:true})
   }
   if(phase==='insert'){
     const rows=req.body?.rows
     if(!Array.isArray(rows)||rows.length>500)return err(res,400,'Invalid restore batch')
     if(rows.length){
       const {error}=await db.from(table).insert(rows)
       if(error)return err(res,500,'Could not restore '+table+': '+error.message)
     }
     return res.json({ok:true})
   }
   return err(res,400,'Invalid restore phase')
 }

 async function hasGrant(module, verb) {
   if (user.role === 'admin') return true
   if (!user.role_id) return false
   const field = 'can_' + verb
   const {data,error} = await db.from('permissions').select('*').eq('role_id',user.role_id).eq('module',module).maybeSingle()
   return !error && data?.can_view === true && data[field] === true
 }
 const operationGrants = {createParcel:['parcels','create'], testing:['purchasing','view'], testingSave:['purchasing','edit'], testingIssue:['purchasing','create'], testingComplete:['purchasing','edit']}
 if(Object.hasOwn(operationGrants,action) && !await hasGrant(...operationGrants[action])) return err(res,403,'Permission required')
 if(action==='createParcel'&&req.method==='POST'){
   const payload=req.body?.parcel
   if(!payload||typeof payload!=='object'||!Array.isArray(payload.items)||!Array.isArray(payload.custom_items))return err(res,400,'Invalid parcel data')
   const {data:number,error:numberError}=await db.rpc('allocate_parcel_number_2026')
   if(numberError||!number)return err(res,500,'Could not allocate parcel number')
   const {data,error}=await db.from('parcels').insert({...payload,id:number}).select('id').single()
   if(error)return err(res,500,'Could not create parcel: '+error.message)
   return res.json({id:data.id})
 }

 if(action==='testing'&&req.method==='GET'){
   const [requirements,issued,suppliers,orders]=await Promise.all([
     db.from('testing_requirements').select('*').order('created_at',{ascending:false}).limit(5000),
     db.from('testing_orders').select('*').order('issued_at',{ascending:false}).limit(2000),
     db.from('suppliers').select('id,name,category,phone,email').ilike('category','Testing'),
     db.from('orders').select('id,job_number,style_number,buyer_name,po_number,factory_ref').limit(5000)
   ])
   for(const result of [requirements,issued,suppliers,orders])if(result.error)return err(res,500,'Could not load testing data: '+result.error.message)
   return res.json({requirements:requirements.data||[],testingOrders:issued.data||[],suppliers:suppliers.data||[],orders:orders.data||[]})
 }
 if(action==='testingSave'&&req.method==='POST'){
   const orderId=String(req.body?.orderId||'')
   const rows=req.body?.rows
   if(!orderId||!Array.isArray(rows)||rows.length>500)return err(res,400,'Invalid testing requirements')
   const {data:order}=await db.from('orders').select('id').eq('id',orderId).maybeSingle()
   if(!order)return err(res,404,'Order not found')
   const {data:existing,error:existingError}=await db.from('testing_requirements').select('*').eq('order_id',orderId)
   if(existingError)return err(res,500,'Could not load existing requirements')
   const sourceRows={bom:[],sample:[]}
   for(const row of rows){
     if(!['bom','sample'].includes(row.source_type)||typeof row.source_id!=='string'||String(row.test_name||'').length>200)return err(res,400,'Invalid testing source or test name')
     sourceRows[row.source_type].push(row.source_id)
   }
   const unique=new Set(rows.map(x=>x.source_type+':'+x.source_id))
   if(unique.size!==rows.length)return err(res,400,'Duplicate testing sources')
   const [bom,samples]=await Promise.all([
     sourceRows.bom.length?db.from('bom_items').select('id,name,category,specification,detail').eq('order_id',orderId).in('id',sourceRows.bom):Promise.resolve({data:[]}),
     sourceRows.sample.length?db.from('samples').select('id,sample_number,sample_type,size,color').eq('order_id',orderId).in('id',sourceRows.sample):Promise.resolve({data:[]})
   ])
   if(bom.error||samples.error)return err(res,500,'Could not validate testing sources')
   if((bom.data||[]).length!==sourceRows.bom.length||(samples.data||[]).length!==sourceRows.sample.length)return err(res,400,'One or more sources do not belong to this order')
   const bySource=new Map([...bom.data.map(x=>['bom:'+x.id,{name:x.name||x.category||'BOM item',specification:[x.specification,x.detail].filter(Boolean).join(' · ')}]),...samples.data.map(x=>['sample:'+x.id,{name:x.sample_number||x.sample_type||'Sample',specification:[x.sample_type,x.size,x.color].filter(Boolean).join(' · ')}])])
   const previous=new Map((existing.data||[]).map(x=>[x.source_type+':'+x.source_id,x]))
   for(const old of existing.data||[]){
     const key=old.source_type+':'+old.source_id
     if(!unique.has(key)){
       if(old.status!=='awaiting_order')return err(res,409,'Issued testing requirements cannot be removed')
       const {error}=await db.from('testing_requirements').delete().eq('id',old.id).eq('status','awaiting_order')
       if(error)return err(res,500,'Could not remove requirement')
     }
   }
   for(const row of rows){
     const k=row.source_type+':'+row.source_id,old=previous.get(k)
     if(old&&old.status!=='awaiting_order')continue
     const details=bySource.get(k)
     const payload={order_id:orderId,source_type:row.source_type,source_id:row.source_id,item_name:details.name,specification:details.specification,test_name:String(row.test_name||'').trim()}
     const result=old?await db.from('testing_requirements').update(payload).eq('id',old.id).eq('status','awaiting_order'):await db.from('testing_requirements').insert(payload)
     if(result.error)return err(res,500,'Could not save requirement: '+result.error.message)
   }
   const {error:flagError}=await db.from('orders').update({step_testing:true}).eq('id',orderId)
   if(flagError)return err(res,500,'Could not update wizard step')
   return res.json({ok:true})
 }
 if(action==='testingIssue'&&req.method==='POST'){
   const supplierId=String(req.body?.supplierId||''),ids=req.body?.requirementIds
   if(!supplierId||!Array.isArray(ids)||!ids.length||ids.length>200||new Set(ids).size!==ids.length)return err(res,400,'Choose a testing supplier and valid requirements')
   const {data:supplier}=await db.from('suppliers').select('id').eq('id',supplierId).ilike('category','Testing').maybeSingle()
   if(!supplier)return err(res,400,'Supplier must belong to the Testing category')
   const {data:available,error:lookupError}=await db.from('testing_requirements').select('id,status').in('id',ids)
   if(lookupError||available?.length!==ids.length||available.some(x=>x.status!=='awaiting_order'))return err(res,409,'One or more requirements are no longer available')
   const {data:seq,error:seqError}=await db.rpc('next_testing_order_number')
   if(seqError||!seq)return err(res,500,'Could not allocate testing order number')
   const {data:issued,error:issueError}=await db.from('testing_orders').insert({supplier_id:supplierId,order_number:seq,notes:String(req.body?.notes||'').slice(0,2000)}).select('id,order_number').single()
   if(issueError)return err(res,500,'Could not create testing order')
   const {data:updated,error:updateError}=await db.from('testing_requirements').update({testing_order_id:issued.id,status:'ordered'}).in('id',ids).eq('status','awaiting_order').select('id')
   if(updateError||updated.length!==ids.length){
     await db.from('testing_requirements').update({testing_order_id:null,status:'awaiting_order'}).eq('testing_order_id',issued.id)
     await db.from('testing_orders').delete().eq('id',issued.id)
     return err(res,409,'Testing requirements changed during issue; please refresh')
   }
   return res.json({ok:true,testingOrder:issued})
 }
 if(action==='testingComplete'&&req.method==='POST'){
   const id=String(req.body?.testingOrderId||'')
   const {data:testingOrder}=await db.from('testing_orders').select('id,status').eq('id',id).maybeSingle()
   if(!testingOrder||testingOrder.status!=='ordered')return err(res,409,'Testing order is not open')
   const {error}=await db.from('testing_orders').update({status:'completed'}).eq('id',id).eq('status','ordered')
   if(error)return err(res,500,'Could not complete testing order')
   const {error:detailError}=await db.from('testing_requirements').update({status:'completed'}).eq('testing_order_id',id).eq('status','ordered')
   if(detailError)return err(res,500,'Could not complete testing requirements')
   return res.json({ok:true})
 }

 const type=req.method==='GET'?req.query.type:req.body?.type
 const table=tables[type]
 if(!['addresses','contacts','snapshots'].includes(type))return err(res,400,'Invalid data type')
 if(!await hasGrant(type==='snapshots'?'parcels':'buyers',req.method==='GET'?'view':'edit'))return err(res,403,'Permission required')
 if(type==='snapshots'){
   const parcelId=String(req.method==='GET'?req.query.parcelId:req.body?.parcelId||'')
   if(!parcelId)return err(res,400,'Parcel ID required')
   if(req.method==='GET'){
     const {data,error}=await db.from(table).select('*').eq('parcel_id',parcelId).maybeSingle()
     return error?err(res,500,'Could not load invoice'):res.json({data})
   }
   if(action!=='save')return err(res,400,'Invalid action')
   const {data:parcel}=await db.from('parcels').select('id').eq('id',parcelId).maybeSingle()
   if(!parcel)return err(res,404,'Parcel not found')
   const addressId=String(req.body?.addressId||'')
   const contactId=req.body?.contactId||null
   const {data:address}=await db.from('buyer_addresses').select('*').eq('id',addressId).maybeSingle()
   if(!address)return err(res,400,'Address not found')
   let contact=null
   if(contactId){
     const result=await db.from('buyer_contacts').select('*').eq('id',contactId).eq('buyer_id',address.buyer_id).maybeSingle()
     contact=result.data
     if(!contact)return err(res,400,'Contact does not belong to this buyer')
   }
   const {data:buyer}=await db.from('buyers').select('name,contact_person').eq('id',address.buyer_id).maybeSingle()
   const consignee={name:address.recipient||buyer?.name||'',label:address.label||'',address_line1:address.address_line1||'',address_line2:address.address_line2||'',city:address.city||'',region:address.region||'',postal_code:address.postal_code||'',country:address.country||'',contact_name:contact?.name||buyer?.contact_person||'',phone:contact?.phone||address.phone||'',email:contact?.email||address.email||''}
   const {data,error}=await db.from(table).upsert({parcel_id:parcelId,buyer_id:address.buyer_id,address_id:addressId,contact_id:contactId,consignee,updated_at:new Date().toISOString()},{onConflict:'parcel_id'}).select('*').single()
   return error?err(res,500,'Could not save invoice'):res.json({data})
 }
 const buyerId=String(req.method==='GET'?req.query.buyerId:req.body?.buyerId||'')
 if(req.method==='GET'&&action==='check'){
   const {error}=await db.from(table).select('id').limit(1)
   return error?err(res,500,'Storage unavailable'):res.json({ok:true})
 }
 if(!buyerId)return err(res,400,'Buyer ID required')
 const {data:buyer}=await db.from('buyers').select('id').eq('id',buyerId).maybeSingle()
 if(!buyer)return err(res,404,'Buyer not found')
 if(req.method==='GET'){
   const {data,error}=await db.from(table).select('*').eq('buyer_id',buyerId).order('created_at')
   return error?err(res,500,'Could not load buyer details'):res.json({data:data||[]})
 }
 if(action!=='sync')return err(res,400,'Invalid action')

 const rows=req.body?.rows
 if(!Array.isArray(rows)||rows.length>100)return err(res,400,'Invalid records')
 if(rows.length&&rows.filter(r=>r.is_default).length!==1)return err(res,400,'Select exactly one default')
 const {data:old,error:oldError}=await db.from(table).select('id').eq('buyer_id',buyerId)
 if(oldError)return err(res,500,'Could not read existing details')
 const oldIds=new Set((old||[]).map(x=>x.id))
 for(const row of rows)if(row.id&&!oldIds.has(row.id))return err(res,400,'Record does not belong to buyer')
 const keep=new Set(rows.map(r=>r.id).filter(Boolean))
 const removed=(old||[]).map(r=>r.id).filter(id=>!keep.has(id))
 // Clear old defaults before upserting the new default to satisfy unique index.
 const {error:clearError}=await db.from(table).update({is_default:false}).eq('buyer_id',buyerId)
 if(clearError)return err(res,500,'Could not prepare default record')
 const allowed=type==='addresses'?['label','recipient','address_line1','address_line2','city','region','postal_code','country','phone','email','is_default']:['name','designation','department','phone','email','is_default']
 const incoming=rows.map(row=>({buyer_id:buyerId,...(row.id?{id:row.id}:{}),...Object.fromEntries(allowed.map(k=>[k,row[k]??(k==='is_default'?false:'')]))}))
 if(incoming.length){
   const {error}=await db.from(table).upsert(incoming)
   if(error)return err(res,500,'Could not save buyer details')
 }
 if(removed.length){
   const {error}=await db.from(table).delete().in('id',removed).eq('buyer_id',buyerId)
   if(error)return err(res,500,'Could not remove old buyer details')
 }
 return res.json({ok:true})
}
