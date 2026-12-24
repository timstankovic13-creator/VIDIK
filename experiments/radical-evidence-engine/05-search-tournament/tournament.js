'use strict';
const { reciprocalRankFusion, scoreArmYield } = require('../strategy-tournament');
module.exports = {
  reciprocalRankFusion,
  scoreArmYield,
  compareArms(arms) {
    return arms.map(a => ({ id: a.id, ...scoreArmYield(a) }))
      .sort((a, b) => b.usefulPerRequest - a.usefulPerRequest);
  }
};
