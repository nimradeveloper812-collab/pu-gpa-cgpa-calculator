/**
 * Semester GPA & CGPA Calculator
 * Mobile-app UI with 4.00 grading scale, ceiling rounding, and academic standing logic.
 */

// GRADE_SCALE is shared with the required grade calculator.

const GRADE_TO_GP_MAP = {
  'A':  { gp: 4.00, css: 'badge-a' },
  'A-': { gp: 3.70, css: 'badge-a' },
  'B+': { gp: 3.30, css: 'badge-b' },
  'B':  { gp: 3.00, css: 'badge-b' },
  'B-': { gp: 2.70, css: 'badge-b' },
  'C+': { gp: 2.30, css: 'badge-c' },
  'C':  { gp: 2.00, css: 'badge-c' },
  'C-': { gp: 1.70, css: 'badge-c' },
  'D':  { gp: 1.00, css: 'badge-d' },
  'F':  { gp: 0.00,  css: 'badge-f' }
};

const STORAGE_KEY = 'PU_PUBLIC_TAB_V1';
const TOTAL_SEMESTERS = 8;
const DEFAULT_COURSES_PER_SEM = 4;

const appState = {
  activeTab: 1,
  activeView: 'viewCalculator',
  semesters: []
};

let pendingConfirmAction = null;
let toastTimer = null;
let targetFieldsTouched = false;

// ==========================================================================
// Helpers & Persistence
// ==========================================================================

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createEmptyCourse() {
  return {
    code: '',
    credits: 3,
    mode: 'marks',
    rawMarks: '',
    grade: 'A'
  };
}

function createDefaultSemester(semNum) {
  const courses = [];
  for (let i = 0; i < DEFAULT_COURSES_PER_SEM; i++) {
    courses.push(createEmptyCourse());
  }
  return {
    semNumber: semNum,
    included: true,
    courses
  };
}

function resetStateToDefaults() {
  document.getElementById('compare-grade').value = '';
  appState.activeTab = 1;
  appState.semesters = [];
  for (let s = 1; s <= TOTAL_SEMESTERS; s++) {
    appState.semesters.push(createDefaultSemester(s));
  }
}

function restoreRecord(parsed) {
  resetStateToDefaults();
    if (!parsed || !Array.isArray(parsed.semesters) || parsed.semesters.length !== TOTAL_SEMESTERS) {
      throw new Error('Invalid semester record');
    }

    if (Number.isInteger(parsed.activeTab) && parsed.activeTab >= 1 && parsed.activeTab <= TOTAL_SEMESTERS) {
      appState.activeTab = parsed.activeTab;
    }

    appState.semesters = parsed.semesters.map((sem, idx) => {
      const courses = Array.isArray(sem.courses) && sem.courses.length > 0
        ? sem.courses.map(c => ({
            code: typeof c.code === 'string' ? c.code : '',
            credits: [1, 2, 3, 4, 5, 6].includes(Number(c.credits)) ? Number(c.credits) : 3,
            mode: c.mode === 'grade' ? 'grade' : 'marks',
            rawMarks: c.rawMarks !== undefined && c.rawMarks !== null ? String(c.rawMarks) : '',
            grade: Object.hasOwn(GRADE_TO_GP_MAP, c.grade) ? c.grade : 'A'
          }))
        : [createEmptyCourse()];

      return {
        semNumber: idx + 1,
        included: typeof sem.included === 'boolean' ? sem.included : true,
        courses
      };
    });
}

function saveStateToStorage() {
  const record = { activeTab: appState.activeTab, semesters: appState.semesters };
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    document.getElementById('storageNote').textContent = 'Storage is unavailable. Print or save a PDF before refreshing or closing this page.';
  }
}

function showToast(message) {
  const toast = document.getElementById('appToast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 2400);
}

// ==========================================================================
// GPA & CGPA Calculation Engine
// ==========================================================================

/**
 * Ceiling Rounding Rule: any fraction of marks counts as 1 full mark.
 */
function roundMarks(raw) {
  if (raw === '' || raw === null || raw === undefined) return null;
  const num = parseFloat(raw);
  if (Number.isNaN(num)) return null;
  if (num <= 0) return 0;
  return Math.min(100, Math.ceil(num));
}

function getGradeDataFromMarks(roundedMarks) {
  if (roundedMarks === null || Number.isNaN(roundedMarks)) {
    return { grade: '--', gp: 0.0, css: '' };
  }
  for (const entry of GRADE_SCALE) {
    if (roundedMarks >= entry.min) {
      return { grade: entry.grade, gp: entry.gp, css: entry.css };
    }
  }
  return { grade: 'F', gp: 0.0, css: 'badge-f' };
}

function getCourseEvaluation(course) {
  const credits = parseFloat(course.credits) || 0;
  if (course.mode === 'marks') {
    const rounded = roundMarks(course.rawMarks);
    if (rounded === null) {
      return { hasValue: false, credits, grade: '--', gp: 0, css: '', effectiveMarks: null, roundedFrom: null };
    }
    const rawNum = parseFloat(course.rawMarks);
    const gradeInfo = getGradeDataFromMarks(rounded);
    const roundedFrom = (!Number.isNaN(rawNum) && rawNum > 0 && rawNum <= 100 && rounded !== rawNum)
      ? rawNum
      : null;
    const isOverMax = !Number.isNaN(rawNum) && rawNum > 100;
    return {
      hasValue: true,
      credits,
      grade: gradeInfo.grade,
      gp: gradeInfo.gp,
      css: gradeInfo.css,
      effectiveMarks: rounded,
      roundedFrom,
      isOverMax
    };
  }

  const gradeInfo = GRADE_TO_GP_MAP[course.grade] || GRADE_TO_GP_MAP['F'];
  return {
    hasValue: true,
    credits,
    grade: course.grade,
    gp: gradeInfo.gp,
    css: gradeInfo.css,
    effectiveMarks: null,
    roundedFrom: null,
    isOverMax: false
  };
}

function calculateSemesterStats(semester) {
  let totalCredits = 0;
  let totalWeightedGP = 0;
  let totalWeightedMarks = 0;
  let evaluatedCourses = 0;
  let fCount = 0;
  let dCount = 0;

  semester.courses.forEach(course => {
    const ev = getCourseEvaluation(course);
    if (!ev.hasValue || ev.credits <= 0) return;

    evaluatedCourses++;
    if (ev.grade === 'F') fCount++;
    if (ev.grade === 'D') dCount++;

    totalCredits += ev.credits;
    totalWeightedGP += ev.credits * ev.gp;
    totalWeightedMarks += ev.credits * ev.effectiveMarks;
  });

  return {
    totalCredits,
    totalWeightedGP,
    totalWeightedMarks,
    gpa: totalCredits > 0 ? totalWeightedGP / totalCredits : 0,
    opm: semester.courses.some(c => c.mode === 'grade') ? null : totalCredits > 0 ? totalWeightedMarks / totalCredits : 0,
    evaluatedCourses,
    fCount,
    dCount
  };
}

function getAcademicStanding(semNumber, scoreForCheck, totalCreditsEvaluated, probationsBefore = 0) {
  if (totalCreditsEvaluated === 0) {
    return { status: 'pending', badgeText: 'Enter marks below', badgeClass: '' };
  }

  if (semNumber === 1) {
    if (scoreForCheck >= 2.00) {
      return { status: 'promoted', badgeText: 'At or above 2.00', badgeClass: 'status-promoted' };
    }
    if (scoreForCheck >= 1.50) {
      return { status: 'probation', badgeText: 'GPA 1.50–1.99', badgeClass: 'status-probation' };
    }
    return { status: 'dropped', badgeText: 'GPA below 1.50', badgeClass: 'status-drop' };
  }

  if (scoreForCheck >= 2.00) {
    return {
      status: 'promoted',
      badgeText: semNumber === 8 ? 'CGPA ≥ 2.00' : 'At or above 2.00',
      badgeClass: 'status-promoted'
    };
  }
  if (scoreForCheck >= 1.70) {
    const probNum = probationsBefore + 1;
    if (probNum > 2) {
      return { status: 'dropped', badgeText: 'Check probation limit', badgeClass: 'status-drop' };
    }
    return {
      status: 'probation',
      badgeText: probNum === 2 ? 'Below 2.00 again' : 'CGPA 1.70–1.99',
      badgeClass: 'status-probation'
    };
  }
  return { status: 'dropped', badgeText: 'CGPA below 1.70', badgeClass: 'status-drop' };
}

function computeAllMetrics() {
  let overallCredits = 0;
  let overallWeightedGP = 0;
  let overallWeightedMarks = 0;
  let activeSemesterCount = 0;
  let highestIncludedSem = 0;
  let probationCount = 0;

  const perSem = appState.semesters.map((sem, idx) => {
    const semNum = idx + 1;
    const stats = calculateSemesterStats(sem);

    let runningStanding = { status: 'pending', badgeText: 'Enter marks below', badgeClass: '' };
    if (sem.included && stats.totalCredits > 0) {
      activeSemesterCount++;
      highestIncludedSem = semNum;
      overallCredits += stats.totalCredits;
      overallWeightedGP += stats.totalWeightedGP;
      overallWeightedMarks += stats.totalWeightedMarks;

      const runningCGPA = overallWeightedGP / overallCredits;
      const checkSemNum = activeSemesterCount === 1 && semNum === 1 ? 1 : Math.max(2, semNum);
      runningStanding = getAcademicStanding(checkSemNum, runningCGPA, overallCredits, probationCount);
      if (runningStanding.status === 'probation') {
        probationCount++;
      }
    } else if (stats.totalCredits > 0) {
      // Excluded semester: evaluate its standalone GPA standing without affecting cumulative probation count
      runningStanding = getAcademicStanding(semNum === 1 ? 1 : 2, stats.gpa, stats.totalCredits, 0);
    }

    return { sem, semNum, stats, standing: runningStanding };
  });

  const finalCGPA = overallCredits > 0 ? overallWeightedGP / overallCredits : 0;
  const finalOPM = perSem.some(row => row.sem.included && row.stats.opm === null) ? null : overallCredits > 0 ? overallWeightedMarks / overallCredits : 0;
  const overallStanding = getAcademicStanding(
    highestIncludedSem === 1 && activeSemesterCount === 1 ? 1 : Math.max(2, highestIncludedSem),
    finalCGPA,
    overallCredits,
    Math.max(0, probationCount - 1)
  );

  return {
    perSem,
    overallCredits,
    overallWeightedGP,
    finalCGPA,
    finalOPM,
    activeSemesterCount,
    overallStanding
  };
}

// ==========================================================================
// Rendering
// ==========================================================================

function renderSemesterPills(metrics) {
  const pillsContainer = document.getElementById('semesterPills');
  if (!pillsContainer) return;

  pillsContainer.innerHTML = '';
  metrics.perSem.forEach(({ semNum, stats }) => {
    const btn = document.createElement('button');
    const isActive = appState.activeTab === semNum;
    btn.className = `sem-pill-btn ${isActive ? 'active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    btn.dataset.sem = semNum;

    const gpaSpan = document.createElement('span');
    gpaSpan.className = `sem-pill-gpa ${stats.evaluatedCourses > 0 ? '' : 'is-empty'}`;
    gpaSpan.textContent = stats.evaluatedCourses > 0 ? stats.gpa.toFixed(2) : '';

    const labelSpan = document.createElement('span');
    labelSpan.textContent = `Sem ${semNum}`;

    btn.appendChild(labelSpan);
    btn.appendChild(gpaSpan);
    btn.addEventListener('click', () => {
      setActiveTab(semNum);
      pillsContainer.querySelector('.active')?.focus({ preventScroll: true });
    });
    pillsContainer.appendChild(btn);
  });

  const activePill = pillsContainer.querySelector('.sem-pill-btn.active');
  if (activePill && pillsContainer.scrollWidth > pillsContainer.clientWidth) {
    const offset = activePill.getBoundingClientRect().left - pillsContainer.getBoundingClientRect().left;
    if (offset < 0 || offset + activePill.offsetWidth > pillsContainer.clientWidth) {
      pillsContainer.scrollLeft += offset - (pillsContainer.clientWidth - activePill.offsetWidth) / 2;
    }
  }
}

function renderActiveSemesterSubjects() {
  const listEl = document.getElementById('subjectsList');
  if (!listEl) return;

  const semIdx = appState.activeTab - 1;
  const sem = appState.semesters[semIdx];

  const headingEl = document.getElementById('activeSemHeading');
  const countChip = document.getElementById('activeSemCountChip');
  if (headingEl) headingEl.textContent = `Semester ${appState.activeTab} Subjects`;
  if (countChip) countChip.textContent = String(sem.courses.length);

  listEl.innerHTML = '';

  sem.courses.forEach((course, courseIdx) => {
    const card = document.createElement('div');
    card.className = 'subject-card';
    card.id = `subjectCard_${semIdx}_${courseIdx}`;

    const ev = getCourseEvaluation(course);
    const gradeOptions = Object.keys(GRADE_TO_GP_MAP)
      .map(g => `<option value="${g}" ${course.grade === g ? 'selected' : ''}>${g} (${GRADE_TO_GP_MAP[g].gp.toFixed(2)})</option>`)
      .join('');

    card.innerHTML = `
      <div class="subject-top">
        <input type="text" class="subject-name-input" placeholder="Subject ${courseIdx + 1} (optional)" aria-label="Subject ${courseIdx + 1} name">
        <select class="select-credits" aria-label="Subject ${courseIdx + 1} credit hours">
          ${[1, 2, 3, 4, 5, 6].map(ch => `<option value="${ch}" ${course.credits === ch ? 'selected' : ''}>${ch} CH</option>`).join('')}
        </select>
        <button class="btn-remove-course" title="Remove subject" aria-label="Remove Subject ${courseIdx + 1}">
          <i class="fa-regular fa-trash-can"></i>
        </button>
      </div>
      <div class="subject-bottom">
        <div class="subject-entry-area">
          ${course.mode === 'marks' ? `
            <div class="marks-input-wrap">
              <input type="number" inputmode="decimal" step="0.1" min="0" max="100" class="input-marks" placeholder="Marks 0–100" aria-label="Subject ${courseIdx + 1} marks">
              <button type="button" class="btn-mode-pill" data-next-mode="grade" title="Switch to Grade selection">Grade</button>
            </div>
            <div class="ceiling-hint" id="ceilHint_${semIdx}_${courseIdx}" ${ev.isOverMax ? 'style="color:#c92a2a;"' : ''} ${ev.roundedFrom !== null || ev.isOverMax ? '' : 'hidden'}>
              ${ev.isOverMax ? 'Max 100 marks (capped at 100)' : (ev.roundedFrom !== null ? `Rounded: ${ev.roundedFrom} &rarr; ${ev.effectiveMarks}` : '')}
            </div>
          ` : `
            <div class="marks-input-wrap">
              <select class="select-grade" aria-label="Select letter grade">
                ${gradeOptions}
              </select>
              <button type="button" class="btn-mode-pill" data-next-mode="marks" title="Switch to Marks input">Marks</button>
            </div>
          `}
        </div>
        <div class="subject-result-box">
          <span class="grade-pill ${ev.css}" id="cellGrade_${semIdx}_${courseIdx}">${ev.hasValue ? ev.grade : '--'}</span>
          <span class="gp-subtext" id="cellGP_${semIdx}_${courseIdx}" ${ev.hasValue ? '' : 'hidden'}>${ev.hasValue ? ev.gp.toFixed(2) + ' GP' : ''}</span>
          <span class="repeat-tag ${ev.grade === 'F' ? 'is-fail' : 'is-low'}" id="cellRepeat_${semIdx}_${courseIdx}" ${ev.hasValue && (ev.grade === 'F' || ev.grade === 'D') ? '' : 'hidden'}>
            ${ev.grade === 'F' ? 'Repeat (F)' : (ev.grade === 'D' ? 'Low Pass' : '')}
          </span>
        </div>
      </div>
    `;

    // Safely assign input values without HTML attribute escaping pitfalls
    const nameInput = card.querySelector('.subject-name-input');
    nameInput.value = course.code || '';
    nameInput.addEventListener('input', e => {
      course.code = e.target.value;
      renderComparison();
      saveStateToStorage();
    });

    const creditSelect = card.querySelector('.select-credits');
    creditSelect.addEventListener('change', e => {
      course.credits = parseFloat(e.target.value) || 3;
      saveStateToStorage();
      updateAllCalculations();
    });

    const modeBtn = card.querySelector('.btn-mode-pill');
    if (modeBtn) {
      modeBtn.addEventListener('click', () => {
        course.mode = modeBtn.dataset.nextMode === 'grade' ? 'grade' : 'marks';
        saveStateToStorage();
        renderActiveSemesterSubjects();
        updateAllCalculations();
      });
    }

    if (course.mode === 'marks') {
      const marksInput = card.querySelector('.input-marks');
      marksInput.value = course.rawMarks;
      marksInput.addEventListener('input', e => {
        course.rawMarks = e.target.value;
        saveStateToStorage();
        updateSingleSubjectDisplay(semIdx, courseIdx);
        updateAllCalculations();
      });

    } else {
      const gradeSelect = card.querySelector('.select-grade');
      gradeSelect.addEventListener('change', e => {
        course.grade = e.target.value;
        saveStateToStorage();
        updateSingleSubjectDisplay(semIdx, courseIdx);
        updateAllCalculations();
      });
    }

    const removeBtn = card.querySelector('.btn-remove-course');
    removeBtn.addEventListener('click', () => {
      if (sem.courses.length <= 1) {
        showToast('Keep at least 1 subject in a semester');
        return;
      }
      sem.courses.splice(courseIdx, 1);
      document.getElementById('compare-grade').value = '';
      saveStateToStorage();
      renderActiveSemesterSubjects();
      updateAllCalculations();
    });

    listEl.appendChild(card);
  });
}

function updateSingleSubjectDisplay(semIdx, courseIdx) {
  const course = appState.semesters[semIdx].courses[courseIdx];
  const ev = getCourseEvaluation(course);

  const gradeEl = document.getElementById(`cellGrade_${semIdx}_${courseIdx}`);
  const gpEl = document.getElementById(`cellGP_${semIdx}_${courseIdx}`);
  const repeatEl = document.getElementById(`cellRepeat_${semIdx}_${courseIdx}`);
  const ceilEl = document.getElementById(`ceilHint_${semIdx}_${courseIdx}`);

  if (gradeEl) {
    gradeEl.textContent = ev.hasValue ? ev.grade : '--';
    gradeEl.className = `grade-pill ${ev.css}`;
  }
  if (gpEl) {
    gpEl.hidden = !ev.hasValue;
    gpEl.textContent = ev.hasValue ? `${ev.gp.toFixed(2)} GP` : '';
  }
  if (repeatEl) {
    if (ev.hasValue && ev.grade === 'F') {
      repeatEl.hidden = false;
      repeatEl.className = 'repeat-tag is-fail';
      repeatEl.textContent = 'Repeat (F)';
    } else if (ev.hasValue && ev.grade === 'D') {
      repeatEl.hidden = false;
      repeatEl.className = 'repeat-tag is-low';
      repeatEl.textContent = 'Low Pass';
    } else {
      repeatEl.hidden = true;
    }
  }
  if (ceilEl) {
    if (ev.isOverMax) {
      ceilEl.hidden = false;
      ceilEl.style.color = '#c92a2a';
      ceilEl.textContent = 'Max 100 marks (capped at 100)';
    } else if (ev.roundedFrom !== null) {
      ceilEl.hidden = false;
      ceilEl.style.color = '';
      ceilEl.textContent = `Rounded: ${ev.roundedFrom} → ${ev.effectiveMarks}`;
    } else {
      ceilEl.hidden = true;
      ceilEl.style.color = '';
    }
  }
}

function renderSemestersOverview(metrics) {
  const ovCGPA = document.getElementById('ovCGPA');
  const ovOPM = document.getElementById('ovOPM');
  const ovCredits = document.getElementById('ovCredits');
  const ovStandingText = document.getElementById('ovStandingText');
  const listEl = document.getElementById('semestersOverviewList');

  if (ovCGPA) ovCGPA.textContent = metrics.finalCGPA.toFixed(2);
  if (ovOPM) ovOPM.textContent = metrics.finalOPM === null ? "—" : `${metrics.finalOPM.toFixed(1)}%`;
  if (ovCredits) ovCredits.textContent = `${metrics.overallCredits} CH`;
  if (ovStandingText) ovStandingText.textContent = metrics.overallStanding.badgeText;

  if (!listEl) return;
  listEl.innerHTML = '';

  metrics.perSem.forEach(({ sem, semNum, stats }, idx) => {
    const hasMarks = stats.evaluatedCourses > 0;
    const card = document.createElement('div');
    card.className = `sem-overview-card ${hasMarks ? 'has-marks' : 'is-empty-sem'} ${!sem.included ? 'is-excluded' : ''}`;

    card.innerHTML = `
      <div class="sem-ov-info">
        <div class="sem-ov-top">
          <span class="sem-ov-name">Semester ${semNum}</span>
          <span class="sem-ov-gpa-badge ${hasMarks ? '' : 'is-empty'}">
            ${hasMarks ? stats.gpa.toFixed(2) + ' GPA' : 'Empty'}
          </span>
        </div>
        <div class="sem-ov-meta">
          ${hasMarks
            ? `${stats.evaluatedCourses} subject${stats.evaluatedCourses === 1 ? '' : 's'} · ${stats.totalCredits} CH · ${stats.opm === null ? "OPM unavailable" : stats.opm.toFixed(1) + "% OPM"}${!sem.included ? ' (Excluded)' : ''}`
            : 'Tap to add marks'}
        </div>
      </div>
      <div class="sem-ov-actions">
        <label class="toggle-switch" title="Include Semester ${semNum} in CGPA">
          <input type="checkbox" ${sem.included ? 'checked' : ''} aria-label="Include Semester ${semNum} in CGPA">
          <span class="toggle-slider"></span>
        </label>
        <button class="sem-ov-open-btn" title="Open Semester ${semNum}" aria-label="Edit Semester ${semNum}">
          <i class="fa-solid fa-chevron-right"></i>
        </button>
      </div>
    `;

    const jumpToSem = () => {
      appState.activeTab = semNum;
      saveStateToStorage();
      switchView('viewCalculator');
      renderActiveSemesterSubjects();
      updateAllCalculations();
    };

    card.querySelector('.sem-ov-info').addEventListener('click', jumpToSem);
    card.querySelector('.sem-ov-open-btn').addEventListener('click', jumpToSem);

    const chk = card.querySelector('input[type="checkbox"]');
    chk.addEventListener('change', () => {
      appState.semesters[idx].included = chk.checked;
      saveStateToStorage();
      updateAllCalculations();
    });

    listEl.appendChild(card);
  });
}

function updateAllCalculations() {
  const metrics = computeAllMetrics();
  const activeEntry = metrics.perSem[appState.activeTab - 1];
  const activeStats = activeEntry.stats;

  // Hero card
  const heroSemTitle = document.getElementById('heroSemTitle');
  const heroSemGPA = document.getElementById('heroSemGPA');
  const heroSemCredits = document.getElementById('heroSemCredits');
  const heroSemOPM = document.getElementById('heroSemOPM');
  const displayCGPA = document.getElementById('displayCGPA');
  const activeSemCountEl = document.getElementById('activeSemesterCountText');
  const displayTotalCredits = document.getElementById('displayTotalCredits');
  const cgpaBarFill = document.getElementById('cgpaBarFill');
  const standingBadge = document.getElementById('heroSemStandingBadge');

  if (heroSemTitle) heroSemTitle.textContent = `Semester ${appState.activeTab} GPA`;
  if (heroSemGPA) heroSemGPA.textContent = activeStats.evaluatedCourses > 0 ? activeStats.gpa.toFixed(2) : '0.00';
  if (heroSemCredits) heroSemCredits.textContent = `${activeStats.totalCredits} CH`;
  if (heroSemOPM) heroSemOPM.textContent = activeStats.opm === null ? "OPM —" : activeStats.evaluatedCourses > 0 ? `${activeStats.opm.toFixed(1)}%` : '0.0%';

  if (displayCGPA) displayCGPA.textContent = metrics.finalCGPA.toFixed(2);
  if (activeSemCountEl) {
    activeSemCountEl.textContent = `${metrics.activeSemesterCount} semester${metrics.activeSemesterCount === 1 ? '' : 's'}`;
  }
  if (displayTotalCredits) displayTotalCredits.textContent = `${metrics.overallCredits} CH`;

  if (cgpaBarFill) {
    const pct = Math.min(100, Math.max(0, (metrics.finalCGPA / 4.0) * 100));
    cgpaBarFill.style.width = `${pct}%`;
  }

  // Mini sticky topbar score
  const miniSemLabel = document.getElementById('miniSemLabel');
  const miniSemGPA = document.getElementById('miniSemGPA');
  const miniCGPA = document.getElementById('miniCGPA');
  if (miniSemLabel) miniSemLabel.textContent = `Sem ${appState.activeTab} GPA`;
  if (miniSemGPA) miniSemGPA.textContent = activeStats.evaluatedCourses > 0 ? activeStats.gpa.toFixed(2) : '0.00';
  if (miniCGPA) miniCGPA.textContent = metrics.finalCGPA.toFixed(2);

  // Status pill
  if (standingBadge) {
    if (activeStats.evaluatedCourses === 0) {
      standingBadge.className = 'status-pill';
      standingBadge.innerHTML = '<i class="fa-solid fa-circle-info"></i> <span>Enter marks below</span>';
    } else if (activeStats.fCount > 0) {
      standingBadge.className = 'status-pill status-drop';
      standingBadge.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> <span>${activeEntry.standing.badgeText} · ${activeStats.fCount}F</span>`;
    } else {
      standingBadge.className = `status-pill ${activeEntry.standing.badgeClass}`;
      standingBadge.innerHTML = `<i class="fa-solid fa-circle-check"></i> <span>${activeEntry.standing.badgeText}</span>`;
    }
  }

  // Sync Target Estimator defaults if user hasn't manually edited them
  if (!targetFieldsTouched) {
    const tCGPA = document.getElementById('targetCurrentCGPA');
    const tCreds = document.getElementById('targetCurrentCredits');
    if (tCGPA) tCGPA.value = metrics.overallCredits > 0 ? metrics.finalCGPA.toFixed(2) : '';
    if (tCreds) tCreds.value = metrics.overallCredits > 0 ? String(metrics.overallCredits) : '';
  }

  renderComparison(metrics);
  renderSemesterPills(metrics);
  renderSemestersOverview(metrics);
}

// ==========================================================================
// Navigation & Views
// ==========================================================================

function setActiveTab(semNum) {
  appState.activeTab = semNum;
  saveStateToStorage();
  renderActiveSemesterSubjects();
  updateAllCalculations();
}

const VIEW_HASH_MAP = {
  '#gpa': 'viewCalculator',
  '#semesters': 'viewSemesters',
  '#quick-cgpa': 'viewQuick',
  '#rules': 'viewRules'
};

const VIEW_TO_HASH = {
  viewCalculator: '#gpa',
  viewSemesters: '#semesters',
  viewQuick: '#quick-cgpa',
  viewRules: '#rules'
};

function switchView(viewId, updateHash = true) {
  appState.activeView = viewId;

  document.querySelectorAll('.app-view').forEach(view => {
    const isTarget = view.id === viewId;
    view.hidden = !isTarget;
    view.classList.toggle('active', isTarget);
  });

  document.querySelectorAll('.app-bottom-nav .nav-item').forEach(nav => {
    const isSelected = nav.dataset.view === viewId;
    nav.classList.toggle('active', isSelected);
    nav.setAttribute('aria-selected', isSelected ? 'true' : 'false');
  });

  if (updateHash && window.history && typeof window.history.replaceState === 'function') {
    const nextHash = VIEW_TO_HASH[viewId] || '#gpa';
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  }

  window.scrollTo({ top: 0, behavior: 'instant' });
  updateTopbarScrollState();
}

function updateTopbarScrollState() {
  const topbar = document.querySelector('.app-topbar');
  if (!topbar) return;
  const score = document.getElementById('heroSemGPA');
  const shouldCompact = appState.activeView === 'viewCalculator' &&
    score.getBoundingClientRect().top <= topbar.getBoundingClientRect().bottom;
  topbar.classList.toggle('is-scrolled', shouldCompact);
}

// ==========================================================================
// Modals / Bottom Sheets
// ==========================================================================

function openConfirmSheet(title, desc, confirmLabel, onConfirm) {
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmDesc').textContent = desc;
  document.getElementById('btnConfirmAccept').textContent = confirmLabel;
  pendingConfirmAction = onConfirm;
  document.getElementById('modalConfirm').classList.add('active');
}

function closeConfirmSheet() {
  document.getElementById('modalConfirm').classList.remove('active');
  pendingConfirmAction = null;
}

// ==========================================================================
// Quick CGPA & Target Estimator
// ==========================================================================

function calculateQuickCGPA(silent = false) {
  const prevCGPA = parseFloat(document.getElementById('qcPrevCGPA').value);
  const prevCredits = parseFloat(document.getElementById('qcPrevCredits').value);
  const currGPA = parseFloat(document.getElementById('qcCurrentGPA').value);
  const currCredits = parseFloat(document.getElementById('qcCurrentCredits').value);
  const resultBox = document.getElementById('qcResultBox');

  if (Number.isNaN(prevCGPA) || prevCGPA < 0 || prevCGPA > 4) {
    if (!silent) showToast('Enter Previous CGPA between 0.00 and 4.00');
    return;
  }
  if (Number.isNaN(prevCredits) || prevCredits <= 0) {
    if (!silent) showToast('Enter valid Previous Credits (e.g. 36)');
    return;
  }
  if (Number.isNaN(currGPA) || currGPA < 0 || currGPA > 4) {
    if (!silent) showToast('Enter Current GPA between 0.00 and 4.00');
    return;
  }
  if (Number.isNaN(currCredits) || currCredits <= 0) {
    if (!silent) showToast('Enter valid Current Credits (e.g. 18)');
    return;
  }

  const totalCredits = prevCredits + currCredits;
  const newCGPA = ((prevCGPA * prevCredits) + (currGPA * currCredits)) / totalCredits;

  resultBox.hidden = false;
  document.getElementById('qcResultCGPA').textContent = `${newCGPA.toFixed(2)} / 4.00`;
  document.getElementById('qcResultCredits').textContent = `${totalCredits} Total Credits`;

  const standingEl = document.getElementById('qcResultStanding');
  if (newCGPA >= 2.0) {
    standingEl.className = 'pill-badge pill-success';
    standingEl.textContent = 'Good Standing';
  } else if (newCGPA >= 1.7) {
    standingEl.className = 'pill-badge pill-warning';
    standingEl.textContent = 'Below 2.00';
  } else {
    standingEl.className = 'pill-badge pill-danger';
    standingEl.textContent = 'Below 1.70';
  }
}

function calculateTargetGPA() {
  const curCGPA = parseFloat(document.getElementById('targetCurrentCGPA').value) || 0;
  const curCredits = parseFloat(document.getElementById('targetCurrentCredits').value) || 0;
  const targetCGPA = parseFloat(document.getElementById('targetGoalCGPA').value);
  const upCredits = parseFloat(document.getElementById('targetUpcomingCredits').value);

  if (curCGPA < 0 || curCGPA > 4) {
    showToast('Current CGPA must be between 0.00 and 4.00');
    return;
  }
  if (Number.isNaN(targetCGPA) || targetCGPA < 2.0 || targetCGPA > 4.0) {
    showToast('Enter Target CGPA between 2.00 and 4.00');
    return;
  }
  if (Number.isNaN(upCredits) || upCredits <= 0) {
    showToast('Enter upcoming credit hours (e.g. 18)');
    return;
  }

  const requiredGPA = ((targetCGPA * (curCredits + upCredits)) - (curCGPA * curCredits)) / upCredits;
  const resultCard = document.getElementById('targetResultCard');
  const reqEl = document.getElementById('targetRequiredGPA');
  const statusEl = document.getElementById('targetStatusText');

  resultCard.hidden = false;
  reqEl.textContent = requiredGPA.toFixed(2);

  if (requiredGPA > 4.0) {
    reqEl.style.color = '#b91c1c';
    statusEl.textContent = `Not possible in ${upCredits} credits (max GPA is 4.00). Try adding more upcoming credits.`;
  } else if (requiredGPA <= 0) {
    reqEl.style.color = '#065f46';
    statusEl.textContent = 'Target already secured!';
  } else {
    reqEl.style.color = '#065f46';
    statusEl.textContent = `Maintain ${requiredGPA.toFixed(2)} GPA across the next ${upCredits} credit hours.`;
  }
}

// ==========================================================================
// Print / PDF Result Sheet
// ==========================================================================

function prepareAndTriggerPrint() {
  const container = document.getElementById('printTranscript');
  if (!container) {
    window.print();
    return;
  }

  let totalCredits = 0;
  let totalWeightedGP = 0;
  let semHtml = '';
  let anyEvaluated = false;

  appState.semesters.forEach((sem, idx) => {
    const stats = calculateSemesterStats(sem);
    if (stats.evaluatedCourses === 0) return;
    anyEvaluated = true;

    if (sem.included) {
      totalCredits += stats.totalCredits;
      totalWeightedGP += stats.totalWeightedGP;
    }

    const rows = sem.courses.map((c, cIdx) => {
      const ev = getCourseEvaluation(c);
      if (!ev.hasValue || ev.credits <= 0) return '';
      const wgp = (ev.credits * ev.gp).toFixed(2);
      const name = c.code && c.code.trim() ? escapeHtml(c.code.trim()) : `Subject ${cIdx + 1}`;
      return `
        <tr>
          <td style="border:1px solid #cbd5e1;padding:8px 12px;text-align:left;">${name}</td>
          <td style="border:1px solid #cbd5e1;padding:8px 12px;text-align:center;">${ev.credits}</td>
          <td style="border:1px solid #cbd5e1;padding:8px 12px;text-align:center;">${ev.effectiveMarks ?? "—"}</td>
          <td style="border:1px solid #cbd5e1;padding:8px 12px;text-align:center;font-weight:700;">${ev.grade}</td>
          <td style="border:1px solid #cbd5e1;padding:8px 12px;text-align:center;">${ev.gp.toFixed(2)}</td>
          <td style="border:1px solid #cbd5e1;padding:8px 12px;text-align:center;">${wgp}</td>
        </tr>`;
    }).join('');

    semHtml += `
      <div style="margin-bottom:22px;page-break-inside:avoid;">
        <div style="background:#08284d;color:#ffffff;padding:8px 14px;border-radius:4px 4px 0 0;display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:12pt;font-weight:700;">Semester ${idx + 1}${sem.included ? '' : ' (Excluded from CGPA)'}</span>
          <span style="font-size:12pt;font-weight:700;">GPA: ${stats.gpa.toFixed(2)}</span>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:10.5pt;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th style="border:1px solid #cbd5e1;padding:8px 12px;text-align:left;">Subject</th>
              <th style="border:1px solid #cbd5e1;padding:8px 12px;text-align:center;">Credits</th>
              <th style="border:1px solid #cbd5e1;padding:8px 12px;text-align:center;">Marks</th>
              <th style="border:1px solid #cbd5e1;padding:8px 12px;text-align:center;">Grade</th>
              <th style="border:1px solid #cbd5e1;padding:8px 12px;text-align:center;">GP</th>
              <th style="border:1px solid #cbd5e1;padding:8px 12px;text-align:center;">Weighted GP</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  });

  if (!anyEvaluated) {
    showToast('Enter marks in at least 1 subject first');
    return;
  }

  const finalCGPA = totalCredits > 0 ? (totalWeightedGP / totalCredits).toFixed(2) : '0.00';

  container.innerHTML = `
    <div style="font-family:Arial,sans-serif;padding:24px;max-width:850px;margin:0 auto;color:#0f172a;">
      <div style="display:flex;align-items:center;justify-content:center;gap:14px;border-bottom:2.5px solid #08284d;padding-bottom:12px;margin-bottom:20px;">
        <div style="text-align:left;">
          <div style="font-size:13pt;font-weight:800;color:#08284d;letter-spacing:0.03em;">UNOFFICIAL GPA ESTIMATE</div>
          <div style="font-size:10.5pt;font-weight:700;color:#0082ba;">NimraDev &middot; Based on student entries &middot; Not a university transcript</div>
        </div>
      </div>
      ${semHtml}
      <div style="margin-top:20px;border-top:2.5px solid #08284d;padding-top:12px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:9pt;color:#64748b;">Developed by NimraDev (nimradev.site)</span>
        <span style="font-size:18pt;font-weight:800;color:#08284d;">CGPA: ${finalCGPA}</span>
      </div>
    </div>`;

  window.print();
}

// ==========================================================================
// Event Wiring & Startup
// ==========================================================================

function attachEventListeners() {
  window.addEventListener('scroll', updateTopbarScrollState, { passive: true });
  window.addEventListener('resize', updateTopbarScrollState);

  // Bottom App Navigation
  document.querySelectorAll('.app-bottom-nav .nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('btnGoSemesters')?.addEventListener('click', () => switchView('viewSemesters'));

  // Add Subject
  document.getElementById('btnAddCourse')?.addEventListener('click', () => {
    const semIdx = appState.activeTab - 1;
    const sem = appState.semesters[semIdx];
    sem.courses.push(createEmptyCourse());
    saveStateToStorage();
    renderActiveSemesterSubjects();
    updateAllCalculations();

    const cards = document.querySelectorAll('#subjectsList .subject-card');
    const lastCard = cards[cards.length - 1];
    if (lastCard) {
      lastCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const input = lastCard.querySelector('.input-marks');
      if (input) input.focus({ preventScroll: true });
    }
  });

  // Clear Active Semester
  document.getElementById('btnClearActiveSem')?.addEventListener('click', () => {
    const semNum = appState.activeTab;
    openConfirmSheet(
      `Clear Semester ${semNum}?`,
      `Remove all entered marks and subject names in Semester ${semNum}.`,
      'Clear Semester',
      () => {
        const sem = appState.semesters[semNum - 1];
        document.getElementById('compare-grade').value = '';
        sem.courses.forEach(c => {
          c.rawMarks = '';
          c.code = '';
          c.grade = 'A';
          c.mode = 'marks';
        });
        saveStateToStorage();
        renderActiveSemesterSubjects();
        updateAllCalculations();
        showToast(`Semester ${semNum} cleared`);
      }
    );
  });

  // Reset All
  document.getElementById('btnResetAll')?.addEventListener('click', () => {
    openConfirmSheet(
      'Reset All Data?',
      'This will clear all entered marks and grades across all 8 semesters.',
      'Yes, Reset All',
      () => {
        targetFieldsTouched = false;
        resetStateToDefaults();
        saveStateToStorage();
        renderActiveSemesterSubjects();
        updateAllCalculations();
        switchView('viewCalculator');
        showToast('All semesters reset');
      }
    );
  });

  // Confirm Sheet buttons
  const modalConfirm = document.getElementById('modalConfirm');
  document.getElementById('btnConfirmCancel')?.addEventListener('click', closeConfirmSheet);
  document.getElementById('btnConfirmAccept')?.addEventListener('click', () => {
    const fn = pendingConfirmAction;
    closeConfirmSheet();
    if (typeof fn === 'function') fn();
  });
  modalConfirm?.addEventListener('click', e => {
    if (e.target === modalConfirm) closeConfirmSheet();
  });

  // Print buttons
  document.getElementById('btnPrintReport')?.addEventListener('click', prepareAndTriggerPrint);
  document.getElementById('btnPrintFromOverview')?.addEventListener('click', prepareAndTriggerPrint);

  // Quick CGPA Tool
  ['qcPrevCGPA', 'qcPrevCredits', 'qcCurrentGPA', 'qcCurrentCredits'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => calculateQuickCGPA(true));
  });
  document.getElementById('btnCalcQuickCGPA')?.addEventListener('click', () => calculateQuickCGPA(false));
  document.getElementById('btnResetQuickCGPA')?.addEventListener('click', () => {
    ['qcPrevCGPA', 'qcPrevCredits', 'qcCurrentGPA', 'qcCurrentCredits'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const box = document.getElementById('qcResultBox');
    if (box) box.hidden = true;
  });

  // Target Estimator
  ['targetCurrentCGPA', 'targetCurrentCredits'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => {
      targetFieldsTouched = true;
    });
  });
  document.getElementById('btnCalculateTarget')?.addEventListener('click', calculateTargetGPA);
  document.getElementById('btnResetTarget')?.addEventListener('click', () => {
    targetFieldsTouched = false;
    const goalEl = document.getElementById('targetGoalCGPA');
    const upEl = document.getElementById('targetUpcomingCredits');
    const resEl = document.getElementById('targetResultCard');
    if (goalEl) goalEl.value = '';
    if (upEl) upEl.value = '18';
    if (resEl) resEl.hidden = true;
    updateAllCalculations();
  });
}

function initGradeLookup() {
  const marks = document.getElementById('lookupMarks');
  const credits = document.getElementById('lookupCredits');
  const result = document.getElementById('lookupResult');
  const math = document.getElementById('lookupMath');
  const boundary = document.getElementById('lookupNext');
  function update() {
    const score = marks.valueAsNumber;
    const hours = credits.valueAsNumber;
    if (!Number.isFinite(score) || score < 0 || score > 100 ||
        !Number.isInteger(hours) || hours < 1 || hours > 6) {
      result.textContent = 'Enter marks from 0 to 100 and 1–6 whole credit hours.';
      math.textContent = '';
      boundary.textContent = '';
      return;
    }
    const rounded = roundMarks(score);
    const { grade, gp } = getGradeDataFromMarks(rounded);
    const next = GRADE_SCALE[GRADE_SCALE.findIndex(item => item.grade === grade) - 1];
    boundary.textContent = next
      ? `The next grade is ${next.grade} at ${next.min} rounded marks. That adds ${((next.gp - gp) * hours).toFixed(2)} weighted points for this subject.`
      : 'A is the highest grade. Higher marks within this band do not increase your GPA.';
    result.textContent = `${rounded} marks · ${grade} · ${gp.toFixed(2)} / 4.00`;
    const note = rounded === score ? '' : `${score} rounds up to ${rounded}. `;
    math.textContent = `${note}${gp.toFixed(2)} × ${hours} = ${(gp * hours).toFixed(2)} weighted points.`;
  }
  marks.addEventListener('input', update);
  credits.addEventListener('input', update);
  update();
}

function initApp() {
  initGradeLookup();
  initComparison();
  try {
    const record = sessionStorage.getItem(STORAGE_KEY);
    if (record) restoreRecord(JSON.parse(record));
    else resetStateToDefaults();
  } catch {
    resetStateToDefaults();
  }
  renderActiveSemesterSubjects();
  updateAllCalculations();
  attachEventListeners();
  updateTopbarScrollState();

  const initialView = VIEW_HASH_MAP[window.location.hash];
  if (initialView) {
    switchView(initialView, false);
  }
  window.addEventListener('hashchange', () => {
    const targetView = VIEW_HASH_MAP[window.location.hash];
    if (targetView) switchView(targetView, false);
  });
}

document.addEventListener('DOMContentLoaded', initApp);

// Preview one course without writing the hypothetical grade into the student record.
function initComparison() {
  const subjects = document.getElementById('compare-course');
  const grades = document.getElementById('compare-grade');
  grades.add(new Option('Choose a grade', ''));
  for (const row of GRADE_SCALE) {
    grades.add(new Option(row.grade + ' (' + row.gp.toFixed(2) + ')', row.grade));
  }
  subjects.addEventListener('change', () => renderComparison());
  grades.addEventListener('change', () => renderComparison());
}

function renderComparison(metrics = computeAllMetrics()) {
  const { sem, stats, semNum } = metrics.perSem[appState.activeTab - 1];
  const subjects = document.getElementById('compare-course');
  const grades = document.getElementById('compare-grade');
  const output = document.getElementById('compare-result');
  const detail = document.getElementById('compare-math');
  const selection = subjects.value;
  const options = sem.courses.map((course, i) => {
    const ev = getCourseEvaluation(course);
    const name = course.code.trim() || 'Subject ' + (i + 1);
    return new Option(name + ' · ' + ev.credits + ' CH · ' + (ev.hasValue ? ev.grade : 'pending'), semNum + '-' + i);
  });
  subjects.replaceChildren(...options);
  if (options.some(option => option.value === selection)) subjects.value = selection;
  else grades.value = '';
  const next = GRADE_SCALE.find(row => row.grade === grades.value);
  if (!next) {
    output.textContent = 'Select a possible grade to preview semester ' + semNum + '.';
    detail.textContent = 'Use a blank row for a pending result. Set its credit hours in the subject list above.';
    return;
  }
  const current = getCourseEvaluation(sem.courses[subjects.selectedIndex]);
  const change = current.credits * (next.gp - (current.hasValue ? current.gp : 0));
  const added = current.hasValue ? 0 : current.credits;
  const credits = stats.totalCredits + added;
  const points = stats.totalWeightedGP + change;
  const cgpaCredits = metrics.overallCredits + (sem.included ? added : 0);
  const cgpaPoints = metrics.overallWeightedGP + (sem.included ? change : 0);
  const display = (value, count) => count ? value.toFixed(2) : '—';
  output.textContent = 'GPA ' + display(stats.gpa, stats.totalCredits) + ' → ' + (points / credits).toFixed(2)
    + '  ·  CGPA ' + display(metrics.finalCGPA, metrics.overallCredits) + ' → ' + display(cgpaPoints / cgpaCredits, cgpaCredits);
  detail.textContent = 'Semester ' + semNum + ' would have ' + points.toFixed(2) + ' weighted points over ' + credits + ' credits. '
    + (sem.included ? 'Overall total would be ' + cgpaPoints.toFixed(2) + ' points over ' + cgpaCredits + ' credits.'
      : 'This semester is excluded from your CGPA. Include it in Semesters to see its impact.');
}
