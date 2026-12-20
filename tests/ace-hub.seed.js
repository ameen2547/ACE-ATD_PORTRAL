const { Sheet } = require('./gas-mock');

function seed(env) {
  const db = env.db;
  const roster = [['NAME', 'STGE NAME', 'TEAM', 'ROLE', 'WORK START', 'WORK TIME', 'PASSWORD', 'IDTIKTOK', 'SHIFT', 'STATUS', 'EMPLOYMENT_STATUS', 'EMPLOYEE ID']];
  const ppl = [
    ['Mint', 'T-ACE', 'VJ', 'EMP0001'], ['Bow', 'T-ACE', 'VJ', 'EMP0002'], ['Fah', 'T-ACE', 'VJ', 'EMP0003'],
    ['Mint', 'T-STAR', 'VJ', 'EMP0004'], ['Ice', 'T-STAR', 'VJ', 'EMP0005'], ['Pim', 'T-STAR', 'VJ', 'EMP0006'], ['Nok', 'MC', 'MC', 'EMP0007']
  ];
  ppl.forEach(p => roster.push(['Full ' + p[0], p[0], p[1], p[2], '2026-01-01', '', '12345', '', '', 'Active', 'Active', p[3]]));
  db.sheets.push(new Sheet('vj mc all', roster));
  db.sheets.push(new Sheet('Shift_Settings', [['TEAM', 'WORK_START', 'WORK_END', 'LATE_THRESHOLD', 'Note', 'WORK_DAYS'],
    ['DEFAULT', '08:30:00', '17:30:00', '08:45:00', '', '1,2,3,4,5,6'], ['T-ACE', '18:00:00', '23:59:00', '18:15:00', '', '1,2,3,4,5,6'], ['T-STAR', '18:00:00', '23:59:00', '18:15:00', '', '1,2,3,4,5,6']]));
  const logs = [['LogID', 'Name', 'Date', 'TimeIn', 'TimeOut', 'WorkHours', 'Status', 'IPAddress', 'ImportedBy', 'ImportedAt', 'Dept']];
  let id = 1;
  const workdays = [];
  for (let d = 1; d <= 19; d++) { const key = '2026-12-' + String(d).padStart(2, '0'); const wd = new Date(key + 'T00:00:00Z').getUTCDay(); if (wd !== 0) workdays.push(key); }
  ppl.forEach(p => workdays.forEach(day => {
    if (p[0] === 'Fah' && day === '2026-12-10') return; // on leave
    logs.push(['L' + id++, p[0], day, '18:00:00', '23:00:00', '5', 'ปกติ', '-', 'seed', '', p[1]]);
  }));
  db.sheets.push(new Sheet('Attendance_Logs', logs));
  db.sheets.push(new Sheet('Leave_Requests', [['LeaveID', 'EmployeeID', 'StageName', 'Team', 'LeaveType', 'StartDate', 'EndDate', 'Portion', 'Days', 'Reason', 'Status', 'RequestedBy', 'RequestedAt', 'ReviewedBy', 'ReviewedAt', 'ReviewNote'],
    ['LV1', 'EMP0003', 'Fah', 'T-ACE', 'SICK', '2026-12-10', '2026-12-10', 'FULL', '1', 'ป่วย', 'Approved', 'Fah', '2026-12-09', 'admin', '2026-12-09', '']]));
  db.sheets.push(new Sheet('Holidays', [['Date', 'Name', 'Team', 'CreatedBy', 'CreatedAt'], ['2026-12-05', 'วันพ่อ', 'ALL', 'admin', '']]));
  db.sheets.push(new Sheet('System_Logs', [['LogID', 'Timestamp', 'UserType', 'Username_Name', 'Action', 'IPAddress', 'Details']]));
  db.sheets.push(new Sheet('Admin_Users', [['Username', 'Password', 'Name', 'Role', 'CreatedAt', 'IDTIKTOK'], ['admin', 'admin123', 'Owner', 'Super Admin', '', '']]));
  return { ppl, workdays };
}

// A CSV-like import: one row per person per worked day (Coins), with gaps, a true zero, a total row
// and a sale on Fah's leave day.
function kpiRows(ppl, workdays) {
  const rows = [['business_date', 'employee_id', 'stage_name', 'team', 'metric_unit', 'value', 'channel', 'sessions', 'live_minutes']];
  const base = { EMP0001: 30000, EMP0002: 22000, EMP0003: 15000, EMP0004: 26000, EMP0005: 18000, EMP0006: 9000, EMP0007: 0 };
  ppl.forEach(p => {
    if (p[2] === 'MC') return;
    workdays.forEach((day, i) => {
      if (day === '2026-12-05') return; // holiday
      if (p[3] === 'EMP0006' && i % 3 === 0) return; // Pim: missing data on some days (not zero)
      const v = p[3] === 'EMP0005' && day === '2026-12-08' ? 0 : base[p[3]] + (i % 4) * 1000;
      rows.push([day, p[3], p[0], p[1], 'COINS', String(v), '@' + p[0].toLowerCase(), '1', '240']);
    });
  });
  rows.push(['2026-12-10', 'EMP0003', 'Fah', 'T-ACE', 'COINS', '4000', '@fah', '1', '60']);
  rows.push(['', '', 'รวมทั้งหมด', '', 'COINS', '99999999', '', '', '']);
  return rows;
}

module.exports = { seed, kpiRows };
