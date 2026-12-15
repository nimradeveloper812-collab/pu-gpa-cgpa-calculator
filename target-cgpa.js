'use strict';

function targetEstimate(current, completed, goal, upcoming) {
  const total = completed + upcoming;
  const earned = current * completed;
  const needed = (goal * total - earned) / upcoming;
  return {
    required: Math.max(0, Math.ceil(needed * 100 - 1e-8) / 100),
    maximum: (earned + 4 * upcoming) / total
  };
}

const fields = ['current', 'completed', 'goal', 'upcoming'].map(id => document.getElementById(id));
const result = document.getElementById('plan-result');
const limit = document.getElementById('plan-limit');
function renderEstimate() {
  if (fields.some(field => !field.validity.valid)) {
    result.textContent = 'Use CGPAs from 0 to 4 and whole credit hours. Enter at least one upcoming credit.';
    limit.textContent = '';
    return;
  }
  const { required, maximum } = targetEstimate(...fields.map(field => field.valueAsNumber));
  result.textContent = required > 4
    ? `You would need ${required.toFixed(2)}, above the 4.00 limit.`
    : `Required semester GPA: ${required.toFixed(2)} / 4.00`;
  limit.textContent = `With a 4.00 GPA, your highest possible CGPA would be ${maximum.toFixed(2)}.`;
}
fields.forEach(field => field.addEventListener('input', renderEstimate));
renderEstimate();
