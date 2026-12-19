import fs from 'node:fs';

const stateFile = process.env.FAKE_GH_STATE;
if (!stateFile) {
  console.error('FAKE_GH_STATE not set');
  process.exit(1);
}
const load = () => JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const save = (state) => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
const args = process.argv.slice(2);
const state = load();

function takeValue(flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  return args[idx + 1] ?? null;
}

function takeAll(flag) {
  const values = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag && i + 1 < args.length) values.push(args[i + 1]);
  }
  return values;
}

const failMode = process.env.FAKE_GH_FAIL;
if (failMode && args.slice(0, 2).join(' ') === failMode) {
  console.error(`fake gh: forced failure for ${failMode}`);
  process.exit(1);
}

if (args[0] === 'issue' && args[1] === 'list') {
  const jsonFields = (takeValue('--json') || 'number,title').split(',');
  let issues = state.issues.slice();
  const labelFilter = takeValue('--label');
  if (labelFilter) issues = issues.filter((issue) => issue.labels.includes(labelFilter));
  const stateFilter = takeValue('--state') || 'open';
  if (stateFilter !== 'all') {
    issues = issues.filter((issue) => issue.state.toLowerCase() === stateFilter);
  }
  const out = issues.map((issue) => {
    const obj = {};
    for (const field of jsonFields) {
      if (field === 'labels') obj.labels = issue.labels.map((name) => ({ name }));
      else if (field === 'assignees') obj.assignees = issue.assignees.map((login) => ({ login }));
      else obj[field] = issue[field];
    }
    return obj;
  });
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}

if (args[0] === 'issue' && args[1] === 'create') {
  const title = takeValue('--title');
  const bodyFile = takeValue('--body-file');
  const labels = takeAll('--label');
  const next = state.nextNumber || 1;
  const issue = {
    number: next,
    title,
    body: bodyFile ? fs.readFileSync(bodyFile, 'utf8') : '',
    state: 'OPEN',
    labels: [...new Set(labels)],
    assignees: [],
  };
  state.issues.push(issue);
  state.nextNumber = next + 1;
  save(state);
  process.stdout.write(`https://github.com/fake/conductor/issues/${next}\n`);
  process.exit(0);
}

if (args[0] === 'issue' && args[1] === 'edit') {
  const num = Number(args[2]);
  const issue = state.issues.find((item) => item.number === num);
  if (!issue) {
    console.error(`Could not resolve to an issue with number ${num}`);
    process.exit(1);
  }
  const addLabels = takeAll('--add-label')
    .flatMap((v) => v.split(','))
    .filter(Boolean);
  const removeLabels = takeAll('--remove-label')
    .flatMap((v) => v.split(','))
    .filter(Boolean);
  for (const label of addLabels) if (!issue.labels.includes(label)) issue.labels.push(label);
  issue.labels = issue.labels.filter((label) => !removeLabels.includes(label));
  const assignees = takeAll('--add-assignee').map((a) => (a === '@me' ? 'me' : a));
  for (const assignee of assignees) if (!issue.assignees.includes(assignee)) issue.assignees.push(assignee);
  if (args.includes('--body')) issue.body = takeValue('--body');
  if (args.includes('--body-file')) issue.body = fs.readFileSync(takeValue('--body-file'), 'utf8');
  if (args.includes('--state')) issue.state = String(takeValue('--state')).toUpperCase();
  save(state);
  process.exit(0);
}

if (args[0] === 'issue' && args[1] === 'comment') {
  const num = Number(args[2]);
  const issue = state.issues.find((item) => item.number === num);
  if (!issue) {
    console.error(`Could not resolve to an issue with number ${num}`);
    process.exit(1);
  }
  issue.comments = issue.comments || [];
  issue.comments.push(takeValue('--body'));
  save(state);
  process.exit(0);
}

if (args[0] === 'issue' && args[1] === 'close') {
  const num = Number(args[2]);
  const issue = state.issues.find((item) => item.number === num);
  if (!issue) {
    console.error(`Could not resolve to an issue with number ${num}`);
    process.exit(1);
  }
  issue.state = 'CLOSED';
  const comment = takeValue('--comment');
  if (comment) {
    issue.comments = issue.comments || [];
    issue.comments.push(comment);
  }
  save(state);
  process.exit(0);
}

console.error(`fake gh: unsupported command: ${args.join(' ')}`);
process.exit(1);
