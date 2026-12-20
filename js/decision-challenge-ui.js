'use strict';

(function () {
  const STORAGE_KEY = 'vidik.humanDecisionChallenges.v1';
  const MAX_CHALLENGES = 50;
  const TYPES = {
    assumption: 'Assumption challenge',
    alternative: 'Proposed alternative',
    evidence: 'Evidence concern'
  };

  function loadChallenges() {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(parsed)
        ? parsed.filter(item => item && TYPES[item.type] && typeof item.text === 'string').slice(-MAX_CHALLENGES)
        : [];
    } catch (_) {
      return [];
    }
  }

  let challenges = loadChallenges();

  function saveChallenges() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(challenges.slice(-MAX_CHALLENGES)));
      return true;
    } catch (_) {
      return false;
    }
  }

  function setChallengeType(type) {
    const select = document.getElementById('humanChallengeType');
    const input = document.getElementById('humanChallengeText');
    if (select && TYPES[type]) select.value = type;
    if (input) {
      input.placeholder = type === 'alternative'
        ? 'Describe the alternative VIDIK should consider…'
        : type === 'evidence'
          ? 'Which evidence, source or missing fact concerns you?'
          : 'Which assumption should VIDIK test?';
      input.focus();
    }
    document.getElementById('humanChallengeForm')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderChallenges() {
    const container = document.getElementById('humanChallengeLog');
    const status = document.getElementById('humanChallengeStatus');
    if (!container) return;
    container.replaceChildren();

    if (!challenges.length) {
      const empty = document.createElement('p');
      empty.className = 'muted';
      empty.textContent = 'No human challenges recorded in this browser yet.';
      container.appendChild(empty);
    } else {
      challenges.slice().reverse().forEach(item => {
        const article = document.createElement('article');
        article.className = 'human-challenge-entry';
        const heading = document.createElement('strong');
        heading.textContent = TYPES[item.type];
        const body = document.createElement('p');
        body.textContent = item.text;
        const meta = document.createElement('small');
        meta.textContent = 'Not evidence-verified · Not included in the recommendation · ' + (item.problem || 'No decision problem captured');
        article.append(heading, body, meta);
        container.appendChild(article);
      });
    }
    if (status) status.textContent = challenges.length + ' draft challenge(s) saved locally. These are not yet part of the official decision artifact or audit record.';
  }

  function recordChallenge() {
    const select = document.getElementById('humanChallengeType');
    const input = document.getElementById('humanChallengeText');
    const status = document.getElementById('humanChallengeStatus');
    const text = String(input?.value || '').trim();
    const type = select?.value;
    if (!text) {
      if (status) status.textContent = 'Enter the assumption, alternative or evidence concern before recording it.';
      input?.focus();
      return;
    }
    if (!TYPES[type]) {
      if (status) status.textContent = 'Choose a valid challenge type.';
      return;
    }

    challenges.push({
      id: 'HCH-' + Date.now() + '-' + challenges.length,
      type,
      text: text.slice(0, 2000),
      problem: String(document.getElementById('decisionProblem')?.value || '').trim().slice(0, 500),
      createdAt: new Date().toISOString(),
      status: 'UNVERIFIED_USER_CHALLENGE',
      includedInRecommendation: false,
      persistedToDecisionArtifact: false
    });
    challenges = challenges.slice(-MAX_CHALLENGES);
    const saved = saveChallenges();
    if (input) input.value = '';
    renderChallenges();
    if (status && !saved) status.textContent = 'Challenge captured for this page only; browser storage was unavailable.';
  }

  function exportChallenges() {
    const status = document.getElementById('humanChallengeStatus');
    if (!challenges.length) {
      if (status) status.textContent = 'There are no challenge drafts to export yet.';
      return;
    }
    const bundle = {
      schemaVersion: 'vidik.human-challenge-export.v1',
      exportedAt: new Date().toISOString(),
      decisionProblem: String(document.getElementById('decisionProblem')?.value || '').trim().slice(0, 500),
      recordClass: 'UNVERIFIED_USER_CHALLENGES',
      officialAuditRecord: false,
      recommendationEligible: false,
      evidenceVerified: false,
      challenges: challenges.map(item => ({ ...item }))
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'vidik-human-challenges-' + new Date().toISOString().slice(0, 10) + '.json';
    link.click();
    URL.revokeObjectURL(url);
    if (status) status.textContent = challenges.length + ' unverified challenge(s) exported. The file is a review handoff, not an official audit record.';
  }

  function bind() {
    document.getElementById('challengeAssumption')?.addEventListener('click', () => setChallengeType('assumption'));
    document.getElementById('challengeAddOption')?.addEventListener('click', () => setChallengeType('alternative'));
    document.getElementById('challengeEvidence')?.addEventListener('click', () => setChallengeType('evidence'));
    document.getElementById('challengeBudget')?.addEventListener('click', () => {
      document.getElementById('decision')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      document.getElementById('pool')?.focus();
    });
    document.getElementById('recordHumanChallenge')?.addEventListener('click', recordChallenge);
    document.getElementById('exportHumanChallenges')?.addEventListener('click', exportChallenges);
    document.getElementById('humanChallengeText')?.addEventListener('keydown', event => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) recordChallenge();
    });
    document.getElementById('clearHumanChallenges')?.addEventListener('click', () => {
      challenges = [];
      saveChallenges();
      renderChallenges();
    });
    renderChallenges();
  }

  window.VIDIK_HUMAN_CHALLENGE_DRAFTS = {
    list: () => challenges.map(item => ({ ...item })),
    record: recordChallenge
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
