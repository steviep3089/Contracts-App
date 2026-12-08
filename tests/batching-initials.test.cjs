const test = require("node:test");
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const vm = require("node:vm");
const path = require("node:path");

test("mobile initials follow recorded checks through save and reopen", async () => {
  const screen = (await readFile(path.join(__dirname, "..", "screens", "BatchingWeeklyInspectionScreen.js"), "utf8")).replace(/\r\n/g, "\n");
  const config = await readFile(path.join(__dirname, "..", "config", "batchingWeeklyInspectionConfig.js"), "utf8");
  const helperStart = screen.indexOf("const NOT_OPERATIONAL_LABEL =");
  const helperEnd = screen.indexOf("function createPowderDeliveriesState()", helperStart);
  const effectStart = screen.indexOf("  useEffect(() => {\n    const defaults = Object.fromEntries(");
  const effectEnd = screen.indexOf("  }, [guardChecks, completedBy, maintenanceDaily, envDailyLog]);", effectStart);
  const saveStart = screen.indexOf("  function buildStructuredChecklist()");
  const saveEnd = screen.indexOf("  function buildChecklistPayload(", saveStart);
  const hydrateStart = screen.indexOf("  function hydrateFromSavedRow(");
  const hydrateEnd = screen.indexOf("  useEffect(", hydrateStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart && effectStart >= 0 && effectEnd > effectStart && saveEnd > saveStart && hydrateEnd > hydrateStart);
  const context = {
    exports: {},
    guardChecks: {},
    completedBy: "",
    maintenanceDaily: {},
    envDailyLog: {},
    useEffect: (fn) => { context.effect = fn; },
    buildBatchingSummary: () => ({}),
    inferPlantOption: (value) => value,
    buildNextSundayIsoDate: () => "2026-12-06",
    defaultContractName: "Test",
    setVersion: () => {},
    setCompletedBy: (value) => { context.completedBy = value; },
    setJobTitle: () => {},
    setWeekEndingDate: () => {},
    setPlantName: () => {},
    setGeneralNotes: () => {},
    setDraftRecordId: () => {},
    createWeeklyState: () => ({ health_and_safety: {}, environmental: {}, quality: {} }),
  };
  for (const [setter, field] of [
    ["setGuardChecks", "guardChecks"], ["setMaintenanceDaily", "maintenanceDaily"],
    ["setEnvDailyLog", "envDailyLog"], ["setPowderDeliveries", "powderDeliveries"],
    ["setEnvEmissions", "envEmissions"], ["setQualityDaily", "qualityDaily"],
    ["setWeeklyCompleted", "weeklyCompleted"],
  ]) {
    context[setter] = (value) => {
      context[field] = typeof value === "function" ? value(context[field]) : value;
    };
  }
  vm.runInNewContext(`
    ${config.replaceAll("export const ", "const ")}
    ${screen.slice(helperStart, helperEnd)}
    function createPowderDeliveriesState() { return Object.fromEntries(BATCHING_WEEK_DAYS.map((day) => [day, []])); }
    function createEnvEmissionsState() { return Object.fromEntries(BATCHING_WEEK_DAYS.map((day) => [day, {}])); }
    ${screen.slice(saveStart, saveEnd)}
    ${screen.slice(hydrateStart, hydrateEnd)}
    ${screen.slice(effectStart, effectEnd + "  }, [guardChecks, completedBy, maintenanceDaily, envDailyLog]);".length)}
    exports.createGuard = createGuardChecksState;
    exports.createMaintenance = createMaintenanceDailyState;
    exports.createLog = createEnvDailyLogState;
    exports.createQuality = createQualityDailyState;
    exports.save = buildStructuredChecklist;
    exports.hydrate = hydrateFromSavedRow;
  `, context);

  context.guardChecks = context.exports.createGuard();
  context.maintenanceDaily = context.exports.createMaintenance();
  context.envDailyLog = context.exports.createLog();
  context.powderDeliveries = {};
  context.envEmissions = {};
  context.qualityDaily = context.exports.createQuality();
  context.weeklyCompleted = context.createWeeklyState();
  Object.assign(context.weeklyCompleted.health_and_safety, { weekly_equipment_checks: {}, plant_maintenance_weekly: {} });
  context.weeklyCompleted.environmental.environmental_weekly_checks = {};
  context.weeklyCompleted.quality.quality_weekly_checks = {};
  Object.assign(context, { completedBy: "", version: "2.2", plantName: "Test", weekEndingDate: "2026-12-06", generalNotes: "" });
  const task = Object.keys(context.maintenanceDaily.Monday.tasks)[0];
  context.guardChecks.Tuesday.siteNotOperational = true;
  context.guardChecks.Saturday.checkedBy = "Dana White";
  context.maintenanceDaily.Monday.tasks[task] = "yes";
  context.maintenanceDaily.Saturday.tasks[task] = "yes";
  context.envDailyLog.Monday.pre_start.status = "satisfactory";
  context.envDailyLog.Monday.A.am = { status: "satisfactory", initials: "XY" };
  context.envDailyLog.Monday.A.pm.initials = "stale";

  context.effect();
  assert.equal(context.maintenanceDaily.Monday.initials, "");
  assert.equal(context.maintenanceDaily.Saturday.initials, "DW");
  context.completedBy = "Alex Brown";
  context.effect();
  assert.equal(context.maintenanceDaily.Monday.initials, "AB");
  assert.equal(context.maintenanceDaily.Tuesday.initials, "");
  assert.equal(context.envDailyLog.Monday.pre_start.initials, "AB");
  assert.equal(context.envDailyLog.Monday.A.am.initials, "XY");
  assert.equal(context.envDailyLog.Monday.A.pm.initials, "stale");

  const saved = JSON.parse(JSON.stringify(context.exports.save()));
  assert.equal(saved.environmental.daily_logbook.Monday.A.pm.initials, "");
  assert.equal(saved.environmental.daily_logbook.Monday.A.am.initials, "XY");
  assert.equal(saved.health_and_safety.plant_maintenance_daily.Saturday.initials, "DW");
  context.exports.hydrate({ checklist: saved, completed_by_name: "Alex Brown" });
  context.effect();
  assert.equal(context.envDailyLog.Monday.A.pm.initials, "");
  assert.equal(context.envDailyLog.Monday.A.am.initials, "XY");
  assert.equal(context.maintenanceDaily.Saturday.initials, "DW");
  assert.equal(context.maintenanceDaily.Sunday.initials, "");

  for (const entry of Object.values(context.guardChecks)) entry.siteNotOperational = true;
  const offWeek = context.exports.save();
  for (const day of Object.keys(context.guardChecks)) {
    assert.equal(offWeek.health_and_safety.plant_maintenance_daily[day].initials, "");
    assert.equal(offWeek.environmental.daily_logbook[day].pre_start.initials, "");
  }
});
