import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/+esm";
const supabase = createClient("https://efbkhmfekfujbwfdpfhk.supabase.co", "sb_publishable_N62MLBZ5CQ7016suLKhOmg_wpuQYSbH");
const el = id => document.getElementById(id);
const statusBox=el("chatStatus"), app=el("chatApp"), messagesBox=el("chatMessages");
let session=null, user=null, isAdmin=false, adminMfa=false, activeRoom=null, liveChannel=null, groupRoom=null, privateRoom=null;
const escText=value=>String(value??"");
function status(message,error=false){statusBox.textContent=message;statusBox.classList.toggle("is-error",error);statusBox.hidden=false;}
function timeLabel(value){return new Intl.DateTimeFormat(undefined,{hour:"numeric",minute:"2-digit",month:"short",day:"numeric"}).format(new Date(value));}
function roomButton(room,label){const b=document.createElement("button");b.type="button";b.className="chat-room-option";b.innerHTML='<span class="chat-room-icon chat-room-icon-private">✉</span><span><strong></strong><small>Private conversation</small></span><i>›</i>';b.querySelector("strong").textContent=label;b.dataset.roomId=room.id;b.addEventListener("click",()=>selectRoom(room));return b;}
function setActiveButton(id){document.querySelectorAll(".chat-sidebar .chat-room-option").forEach(b=>b.classList.remove("active"));el(id)?.classList.add("active");}
async function ensureStudentRoom(){
  const found=await supabase.from("chat_rooms").select("*").eq("room_type","private").eq("student_id",user.id).maybeSingle();
  if(found.error) throw found.error;
  if(found.data) return found.data;
  const created=await supabase.from("chat_rooms").insert({room_type:"private",student_id:user.id,created_by:user.id,title:"Private Admin Chat"}).select("*").single();
  if(!created.error) return created.data;
  if(created.error.code==="23505"){
    const retry=await supabase.from("chat_rooms").select("*").eq("room_type","private").eq("student_id",user.id).single();
    if(!retry.error) return retry.data;
  }
  throw created.error;
}
async function loadAdminRooms(){
  const result=await supabase.from("chat_rooms").select("id,student_id,student_name,title,created_at").eq("room_type","private").order("created_at",{ascending:false}).limit(100);
  if(result.error) throw result.error;
  const list=el("adminRoomList");list.replaceChildren();
  if(!result.data.length){const p=document.createElement("p");p.className="chat-list-empty";p.textContent="No student chats yet. They will appear here when students start a private chat.";list.append(p);return;}
  result.data.forEach(room=>list.append(roomButton(room,room.student_name||"Student")));
}
async function getGroupRoom(){
  const result=await supabase.from("chat_rooms").select("*").eq("room_type","group").single();
  if(result.error) throw result.error;
  return result.data;
}
function renderMessage(message){
  if(messagesBox.querySelector('[data-message-id="'+CSS.escape(message.id)+'"]')) return;
  const wrap=document.createElement("article");
  const mine=message.sender_id===user.id;
  wrap.className="chat-message"+(mine?" is-mine":"")+(message.sender_role==="admin"?" is-admin":"");
  wrap.dataset.messageId=message.id;
  const top=document.createElement("div");top.className="chat-message-top";
  const name=document.createElement("span");name.className="chat-message-name";name.textContent=message.sender_name+(message.sender_role==="admin"?" · Admin":"");
  const stamp=document.createElement("time");stamp.className="chat-message-time";stamp.dateTime=message.created_at;stamp.textContent=timeLabel(message.created_at);
  const body=document.createElement("div");body.className="chat-message-body";body.textContent=message.body;
  top.append(name,stamp);wrap.append(top,body);
  if(adminMfa){const actions=document.createElement("div");actions.className="chat-message-actions";const del=document.createElement("button");del.type="button";del.className="chat-message-delete";del.textContent="Remove message";del.addEventListener("click",()=>deleteMessage(message.id));actions.append(del);wrap.append(actions);}
  messagesBox.append(wrap);
}
async function loadMessages(){
  if(!activeRoom) return;
  const result=await supabase.from("chat_messages").select("id,room_id,sender_id,sender_name,sender_role,body,created_at").eq("room_id",activeRoom.id).order("created_at",{ascending:true}).limit(250);
  if(result.error) throw result.error;
  messagesBox.replaceChildren();
  if(!result.data.length){const empty=document.createElement("div");empty.className="chat-empty-state";const strong=document.createElement("strong");strong.textContent=activeRoom.room_type==="group"?"Start the group discussion":"Send your first doubt to the BCA SYNC Admin";const span=document.createElement("span");span.textContent="Keep your message clear and related to BCA studies.";empty.append(strong,span);messagesBox.append(empty);return;}
  result.data.forEach(renderMessage);messagesBox.scrollTop=messagesBox.scrollHeight;
}
async function selectRoom(room){
  activeRoom=room;
  if(liveChannel){await supabase.removeChannel(liveChannel);liveChannel=null;}
  const isGroup=room.room_type==="group";
  el("activeRoomTitle").textContent=isGroup?"Group Discussion":(isAdmin?(room.student_name||"Student")+" · Private Chat":"Private Admin Chat");
  el("activeRoomSubtitle").textContent=isGroup?"Visible to all signed-in BCA SYNC students":"Visible only to this student and authorized administrators";
  el("chatMessageInput").placeholder=isGroup?"Write a study question or helpful reply…":"Ask your doubt privately to the Admin…";
  if(isGroup){setActiveButton("groupRoomButton");}else if(isAdmin){document.querySelectorAll(".chat-sidebar .chat-room-option").forEach(b=>b.classList.remove("active"));el("adminRoomList").querySelector('[data-room-id="'+room.id+'"]')?.classList.add("active");}else{setActiveButton("privateRoomButton");}
  messagesBox.innerHTML='<div class="chat-empty-state"><span>Loading messages…</span></div>';
  await loadMessages();
  liveChannel=supabase.channel("chat-room-"+room.id)
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"chat_messages",filter:"room_id=eq."+room.id},payload=>{
      if(activeRoom?.id===room.id){const empty=messagesBox.querySelector(".chat-empty-state");if(empty)empty.remove();renderMessage(payload.new);messagesBox.scrollTop=messagesBox.scrollHeight;}
    }).subscribe();
}
async function deleteMessage(id){
  if(!adminMfa||!confirm("Remove this message from the chat?")) return;
  const result=await supabase.from("chat_messages").delete().eq("id",id);
  if(result.error){status("Could not remove message: "+result.error.message,true);return;}
  await loadMessages();
}
el("groupRoomButton").addEventListener("click",()=>selectRoom(groupRoom).catch(e=>status(e.message,true)));
el("privateRoomButton").addEventListener("click",()=>selectRoom(privateRoom).catch(e=>status(e.message,true)));
el("chatComposer").addEventListener("submit",async event=>{
  event.preventDefault();
  const input=el("chatMessageInput"), body=input.value.trim(), button=el("chatSendButton");
  if(!body||!activeRoom)return;
  button.disabled=true;
  const result=await supabase.from("chat_messages").insert({room_id:activeRoom.id,sender_id:user.id,body});
  button.disabled=false;
  if(result.error){status("Message could not be sent: "+result.error.message,true);return;}
  input.value="";input.focus();
});
el("chatMessageInput").addEventListener("keydown",event=>{
  if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();el("chatComposer").requestSubmit();}
});
async function start(){
  const auth=await supabase.auth.getSession();session=auth.data.session;user=session?.user;
  if(!user){status("Please log in to use BCA SYNC Doubt Chat. Redirecting to login…");setTimeout(()=>location.href="login.html?mode=login",700);return;}
  const meta=user.app_metadata||{};
  isAdmin=meta.role==="admin"||meta.admin===true;
  const aalResult=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  adminMfa=isAdmin&&!aalResult.error&&aalResult.data?.currentLevel==="aal2";
  el("chatUserLabel").textContent=isAdmin?"Admin":(user.user_metadata?.display_name||"Student");
  if(isAdmin&&!adminMfa){status("You can use Group Discussion. Complete your admin MFA verification to open the private student inbox.");}
  else status("Chat is ready.");
  app.hidden=false;
  groupRoom=await getGroupRoom();
  if(isAdmin){
    el("privateRoomButton").hidden=true;
    if(adminMfa){
      el("adminInboxSection").hidden=false;
      await loadAdminRooms();
      supabase.channel("chat-admin-inbox")
        .on("postgres_changes",{event:"INSERT",schema:"public",table:"chat_rooms",filter:"room_type=eq.private"},()=>loadAdminRooms().catch(console.error))
        .subscribe();
    }
  }else{
    privateRoom=await ensureStudentRoom();
  }
  statusBox.hidden=!(isAdmin&&!adminMfa);
  await selectRoom(groupRoom);
}
start().catch(error=>{console.error("BCA SYNC chat:",error);status("Chat could not load: "+(error.message||"Please refresh and try again."),true);});
supabase.auth.onAuthStateChange((_event,nextSession)=>{
  if(!nextSession?.user){location.href="login.html?mode=login";}
});
