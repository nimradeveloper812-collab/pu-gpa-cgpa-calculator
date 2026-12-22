'use strict';

const fields = ['current','completed','goal','remaining'].map(id => document.getElementById(id));
const result = document.getElementById('plan-result');
const projection = document.getElementById('projection');
const passing = GRADE_SCALE.filter(row => row.gp > 0).reverse();

function updateRequiredGrade() {
  if (fields.some(field => !field.validity.valid)) {
    result.textContent = 'Use GPAs from 0 to 4, whole credit hours and 1–6 credits for the last subject.';
    projection.textContent = '';
    return;
  }
  const [current, completed, goal, remaining] = fields.map(field => field.valueAsNumber);
  const finalGpa = points => (current * completed + points * remaining) / (completed + remaining);
  const minimum = passing.find(row => finalGpa(row.gp) + 1e-10 >= goal);
  if (!minimum) {
    result.textContent = 'This target is above the highest possible GPA.';
    projection.textContent = 'With an A, your semester GPA would be approximately ' + finalGpa(4).toFixed(3) + '. Targets are checked before rounding.';
    return;
  }
  result.textContent = minimum.grade + (minimum.gp === 4 ? '' : ' or higher') + ' · ' + minimum.min + ' rounded marks out of 100';
  projection.textContent = 'Projected semester GPA with ' + minimum.grade + ': ' + finalGpa(minimum.gp).toFixed(2) + ' over ' + (completed + remaining) + ' credits.';
}

fields.forEach(field => field.addEventListener('input', updateRequiredGrade));
updateRequiredGrade();
