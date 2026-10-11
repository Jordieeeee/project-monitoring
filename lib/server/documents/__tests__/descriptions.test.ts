import { beforeEach, describe, expect, it, vi } from "vitest";
import { describeExtractedText, processDescriptionQueue } from "../description-processing.mjs";
const m=vi.hoisted(()=>({user:{id:"gm",role:"GM",orgId:"twd"},version:vi.fn(),update:vi.fn(),audit:vi.fn(),schedule:vi.fn(),project:vi.fn()}));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>m.user}));
vi.mock("../descriptions",()=>({scheduleDescriptions:m.schedule}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{document:{findUniqueOrThrow:async()=>({id:"doc",projectId:"project"})},$transaction:async(fn:(tx:unknown)=>unknown)=>fn({$queryRaw:async()=>[{id:"project"}],document:{findUniqueOrThrow:m.project},documentVersion:{findFirst:m.version,updateMany:m.update},activityLog:{create:m.audit}})}}));
import { editDocumentDescription } from "../actions";
function form(intent="save") {const f=new FormData();f.set("description","Contract covers water-line replacement in Barangay Balele.");f.set("descriptionRevision","2");f.set("intent",intent);return f;}
beforeEach(()=>{vi.clearAllMocks();m.user.role="GM";m.project.mockResolvedValue({deletedAt:null,project:{status:"ONGOING"}});m.version.mockResolvedValue({backend:"LOCAL",descriptionState:"GENERATED",description:"Original description"});m.update.mockResolvedValue({count:1});});
describe("local extractive descriptions",()=>{
 it("quotes only content present in the file, including negative facts and amounts",()=>{
  const input="Balele transmission line contract\nThe project covers replacement of 300mm water lines.\nTotal contract amount is PHP 1,250,000. Work has not started.";
  const result=describeExtractedText(input);expect(result).toContain("Balele transmission line contract");expect(result).toContain("300mm water lines");expect(result).toContain("1,250,000");expect(result).not.toContain("completed");
 });
 it("uses manual fallback for blank images, short OCR noise and unreadable text",()=>{
  for(const input of ["","123 ! ?","Plan", "########################"]) expect(describeExtractedText(input)).toBeNull();
 });
 it("does not truncate a sentence into an invented assertion",()=>{
  const result=describeExtractedText("A".repeat(500)+"\nThis report states that inspection has not been completed.");expect(result).toContain("has not been completed");expect(result).not.toContain("A".repeat(500));
 });
});
describe("authorized description editing",()=>{
 it.each(["ADMIN","GM"])("allows %s manual edits and cancels the worker token",async role=>{
  m.user.role=role;expect((await editDocumentDescription("doc","version",{ok:false},form())).ok).toBe(true);
  expect(m.update).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({documentId:"doc",descriptionRevision:2,state:"READY"}),data:expect.objectContaining({descriptionState:"MANUAL",descriptionJobToken:null,descriptionRevision:{increment:1}})}));
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({action:"DOCUMENT_DESCRIPTION_EDITED",userId:"gm"})}));
 });
 it.each(["SLW_SUBMITTER","TWD_VIEWER"])("rejects retired %s",async role=>{m.user.role=role;await expect(editDocumentDescription("doc","version",{ok:false},form())).rejects.toThrow("Forbidden");expect(m.update).not.toHaveBeenCalled();});
 it("rejects an edit after another person changed the description",async()=>{m.update.mockResolvedValue({count:0});expect((await editDocumentDescription("doc","version",{ok:false},form())).formError).toContain("changed");expect(m.audit).not.toHaveBeenCalled();});
 it("refuses archived project writes",async()=>{m.project.mockResolvedValue({deletedAt:null,project:{status:"ARCHIVED"}});expect((await editDocumentDescription("doc","version",{ok:false},form())).ok).toBe(false);expect(m.update).not.toHaveBeenCalled();});
 it("retains manual descriptions when automatic retry is requested",async()=>{m.version.mockResolvedValue({backend:"LOCAL",descriptionState:"MANUAL"});expect((await editDocumentDescription("doc","version",{ok:false},form("retry"))).ok).toBe(false);expect(m.schedule).not.toHaveBeenCalled();});
 it("queues a retry for local automatic/unavailable versions",async()=>{expect((await editDocumentDescription("doc","version",{ok:false},form("retry"))).ok).toBe(true);expect(m.schedule).toHaveBeenCalled();});
});
describe("durable description queue",()=>{
 it("does not overwrite a manual edit that happened during extraction",async()=>{
  const update=vi.fn().mockResolvedValue({count:0}),audit=vi.fn();
  const db={$queryRaw:vi.fn().mockResolvedValue([{id:"v",documentId:"doc",uploadedById:"admin",mimeType:"application/pdf"}]),$transaction:async(fn:(t:unknown)=>unknown)=>fn({documentVersion:{updateMany:update},activityLog:{create:audit}})};
  await processDescriptionQueue(db,{loadBytes:async()=>Buffer.from("test"),extract:async()=>({description:"source text",source:"PDF text",error:null})});
  expect(update).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({descriptionState:"PROCESSING",descriptionJobToken:expect.any(String)})}));expect(audit).not.toHaveBeenCalled();
 });
 it("finishes extraction failure safely without changing file state",async()=>{
  const update=vi.fn().mockResolvedValue({count:1}), audit=vi.fn();
  const db={$queryRaw:vi.fn().mockResolvedValue([{id:"v",documentId:"doc",uploadedById:"admin",uploaderOrgId:"twd",description:null}]),$transaction:async(fn:(t:unknown)=>unknown)=>fn({documentVersion:{updateMany:update},activityLog:{create:audit}})};
  await processDescriptionQueue(db,{loadBytes:async()=>{throw new Error("private filesystem path")}});
  expect(update).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({descriptionState:"UNAVAILABLE",descriptionError:expect.not.stringContaining("private")})}));
  expect(update.mock.calls[0][0].data.state).toBeUndefined();
  expect(audit).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({orgId:"twd",action:"DOCUMENT_DESCRIPTION_UNAVAILABLE"})}));
 });
});
