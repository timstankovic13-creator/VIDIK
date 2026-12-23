# VIDIK canonical 60 failure matrix (run 51412526135)

Captured from the completed canonical battery before its 60-STRONG assertion. This is historical diagnostic evidence, not a current run. The run completed all 60 cases: 36 STRONG, 15 USEFUL-INCOMPLETE, 9 BLOCKED, 0 NO-RESULT. The five-case blocked diagnostics step is a separate hard-coded cohort and is included separately below; it is not a complete 9-blocked cohort.

## Main observed failure patterns

- Catalogue coverage gap: several blocked cases return zero records from currently selected government sources (customer churn, school absenteeism, remote service delivery, regulatory compliance, data governance).
- Extraction/relevance gap: some sources return many records but yield no relevant leads. Examples include Canadian government catalogues returning 17 records for violent crime but extracting one lead, and 35 records for remote service delivery yielding 7 extracted leads but zero relevance-qualified leads.
- Literature mismatch: OpenAIRE often returns records but no intervention leads; Crossref often returns 20-60 metadata records but extracts zero because controlled-mechanism evidence is absent. These are not substitutes for programme registries.
- Family/class coverage: several cases have some candidates but miss whole expected families or intervention classes. The full case data below preserves those exact gaps.
- Provider reliability: OpenAlex failures occur in some cases; this is a separate acquisition availability issue, not a reason to relax extraction quality.

## All non-STRONG cases

```json
[
  {
    "workspace": "municipal",
    "jurisdiction": "CA",
    "problem": "reduce violent crime",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 3,
    "actionableCount": 3,
    "relevantCount": 3,
    "expectedClassHits": 0,
    "missingFamilies": [],
    "missingClasses": [
      "hot-spots policing",
      "problem-oriented policing",
      "community violence intervention",
      "place/environmental prevention",
      "hospital-based violence intervention",
      "victim services",
      "justice-system diversion",
      "police deployment/resource allocation",
      "lighting/CCTV/place management"
    ],
    "sourceFailureCount": 1,
    "sourceEmptyCount": 15,
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "candidates-found",
        "recordsConsidered": 17,
        "extractedCandidates": 1,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 4,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "candidates-found",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "insufficient-intervention-signal": 2,
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 3,
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 11,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 4,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1,
              "insufficient-intervention-signal": 2,
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidates-found",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 2,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 18
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 6,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 14
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openalex-works",
        "status": "search-failed",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "search-failed",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "municipal",
    "jurisdiction": "CA",
    "problem": "reduce pedestrian injuries",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 4,
    "actionableCount": 4,
    "relevantCount": 4,
    "expectedClassHits": 4,
    "missingFamilies": [
      "public-safety"
    ],
    "missingClasses": [
      "hot-spots policing",
      "problem-oriented policing",
      "focused deterrence",
      "community violence intervention",
      "place/environmental prevention",
      "youth violence prevention",
      "hospital-based violence intervention",
      "victim services",
      "justice-system diversion",
      "police deployment/resource allocation",
      "lighting/CCTV/place management",
      "road engineering",
      "speed management",
      "intersection redesign",
      "active transportation",
      "transit service",
      "parking/pricing",
      "education/enforcement"
    ],
    "sourceFailureCount": 1,
    "sourceEmptyCount": 14,
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "candidate-universe-expanded-incomplete",
        "recordsConsidered": 12,
        "extractedCandidates": 1,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 5
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "candidates-found",
            "recordsConsidered": 1,
            "extractedCandidates": 1,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 5
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 3,
        "extractedCandidates": 1,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "research-grant-excluded": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Recognized Employers Under the Supporting Ontario’s Safe Employers Program",
                "interventionFamily": [
                  "public-safety",
                  "health-service",
                  "employment"
                ],
                "problemTags": [
                  "reduce pedestrian injuries",
                  "health and safety",
                  "santé et sécurité"
                ],
                "discoveryText": "Recognized Employers Under the Supporting Ontario’s Safe Employers Program [Supporting Ontario’s Safe Employers](https://www.ontario.ca/page/supporting-ontarios-safe-employers-program) is a voluntary program that promotes health and safety in the workplace and helps reduce injuries and illness. The Ministry of Labour, Immigration, Training and Skills Development runs the program under the direction of the Chief Prevention Officer (CPO). Employers that are recognized by the program have successfu"
              }
            ]
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidate-universe-expanded-incomplete",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 19
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 19,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 9,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 10,
              "no-executable-research-cue": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openalex-works",
        "status": "search-failed",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "search-failed",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "municipal",
    "jurisdiction": "CA",
    "problem": "reduce homelessness",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 2,
    "actionableCount": 2,
    "relevantCount": 2,
    "expectedClassHits": 2,
    "missingFamilies": [],
    "missingClasses": [
      "prevention/diversion",
      "rent assistance",
      "support services",
      "new affordable housing supply",
      "zoning/planning reform",
      "shelter/service redesign"
    ],
    "sourceFailureCount": 1,
    "sourceEmptyCount": 16,
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 26,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 4,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 2,
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1,
              "insufficient-intervention-signal": 3,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 2,
              "insufficient-intervention-signal": 3
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1,
              "non-intervention-artifact-pattern": 4
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 4,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 12,
        "extractedCandidates": 2,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 2,
              "non-intervention-resource": 2,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectionReasons": {
              "non-intervention-resource": 2,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Federal funding for housing and homelessness",
                "interventionFamily": [
                  "housing",
                  "economic-support",
                  "infrastructure"
                ],
                "problemTags": [
                  "reduce homelessness",
                  "Domicile et communauté",
                  "Gouvernement et finances",
                  "Government and Finance",
                  "Home and community"
                ],
                "discoveryText": "Federal funding for housing and homelessness The amount of federal funding provided to Ontario and its communities for housing and homelessness programs. Funds are itemized by program. The federal government provides funding to provinces / territories for affordable and social housing programs through the Canada Mortgage and Housing Corporation. Current programs include social housing and the Investment in Affordable Housing Program. Projections for 2014-15 and beyond are also included. Domicile"
              },
              {
                "name": "Grant for Women’s Centres",
                "interventionFamily": [
                  "housing",
                  "public-safety",
                  "employment",
                  "economic-support"
                ],
                "problemTags": [
                  "reduce homelessness",
                  "Economy and Business",
                  "Housing Communities and Social Support",
                  "Jobs and employment",
                  "Logement collectivités et soutien social"
                ],
                "discoveryText": "Grant for Women’s Centres The Ontario Women's Directorate supports programs in 25 women's centres in Ontario. These programs help women develop skills and abilities to reduce their vulnerability to poverty and domestic violence. Data includes the following information for the 2012-2013 fiscal year: * organization * location * grant amount Economy and Business Housing Communities and Social Support Jobs and employment Logement collectivités et soutien social Travail et emploi Économie et affaires"
              }
            ]
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidates-found",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 19,
              "no-title-or-query-backed-mechanism": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 9,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 11
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 17,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 3
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openalex-works",
        "status": "search-failed",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "search-failed",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "municipal",
    "jurisdiction": "CA",
    "problem": "reduce construction permitting delays",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 2,
    "actionableCount": 2,
    "relevantCount": 2,
    "expectedClassHits": 2,
    "missingFamilies": [],
    "missingClasses": [
      "zoning reform",
      "development standards",
      "infrastructure sequencing",
      "incentives",
      "fees",
      "public land strategy",
      "planning process redesign"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 16,
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 9,
        "extractedCandidates": 2,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Temporary Foreign Worker Program 2010-2017",
                "interventionFamily": [
                  "employment",
                  "regulatory"
                ],
                "problemTags": [
                  "reduce construction permitting delays"
                ],
                "discoveryText": "Temporary Foreign Worker Program 2010-2017 Understanding Labour Market Impact Assessment statistics: This release displays annual Labour Market Impact Assessment (LMIA) statistics related to positions, geographical location, occupations, sectors and foreign workers by country of origin. It is important to note that the decision to issue a work permit rests with Immigration, Refugees and Citizenship Canada (IRCC) and that not all positions on a positive LMIA result in a work permit. As well, ther"
              }
            ]
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Treatment of oil sands process-affected waters using a pilot-scale hybrid constructed wetland",
                "interventionFamily": [
                  "health-service",
                  "infrastructure"
                ],
                "problemTags": [
                  "reduce construction permitting delays"
                ],
                "discoveryText": "Treatment of oil sands process-affected waters using a pilot-scale hybrid constructed wetland Constructed wetland treatment systems (CWTSs) could provide a passive, low-energy strategy for mitigating risks associated with oil sands process-affected waters (OSPWs). Due to the large volumes (over 975 million m3), heterogeneous composition, and acute and chronic toxicity of OSPW, passive and efficient treatment to decrease risks to biota will be necessary once operators obtain regulatory permission"
              }
            ]
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidates-found",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 16,
              "problem-relevance-gate": 1,
              "missing-title": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 3,
            "rejectionReasons": {
              "non-actionable-controlled-mechanism": 1,
              "no-controlled-mechanism-in-source-text": 16
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "municipal",
    "jurisdiction": "US",
    "problem": "reduce school absenteeism",
    "grade": "BLOCKED",
    "candidateCount": 0,
    "actionableCount": 0,
    "relevantCount": 0,
    "expectedClassHits": 0,
    "missingFamilies": [
      "education"
    ],
    "missingClasses": [],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 11,
    "sourceSearches": [
      {
        "sourceId": "us-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 1,
        "extractedCandidates": 1,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 1,
            "rejectionReasons": {},
            "rejectedCandidateSamples": [
              {
                "name": "school attendance",
                "interventionFamily": [
                  "public-safety",
                  "infrastructure",
                  "education"
                ],
                "problemTags": [
                  "reduce school absenteeism",
                  "aptitude",
                  "attitudes",
                  "children",
                  "family relationships"
                ],
                "discoveryText": "Assessing the Impact of Parental Characteristics, Parental Attitudes, and Parental Engagement on Mentoring Relationship Outcomes, Louisville, Kentucky, and Kentuckiana, 2014-2017 In October 2013, the Pacific Institute for Research and Evaluation (PIRE), in partnership with Big Brothers Big Sisters of Kentuckiana (BBBS-KY), was funded by the Office of Juvenile Justice and Delinquency Prevention (OJJDP) to implement a mentoring research best practices project that explored whether three types of p"
              }
            ]
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 18,
              "missing-title": 1,
              "no-title-or-query-backed-mechanism": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "problem-relevance-gate": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "problem-relevance-gate": 19,
              "no-controlled-mechanism-in-source-text": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "municipal",
    "jurisdiction": "US",
    "problem": "reduce eviction filings",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 2,
    "actionableCount": 2,
    "relevantCount": 2,
    "expectedClassHits": 2,
    "missingFamilies": [],
    "missingClasses": [
      "prevention/diversion",
      "rent assistance",
      "support services",
      "new affordable housing supply",
      "zoning/planning reform",
      "shelter/service redesign"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 9,
    "sourceSearches": [
      {
        "sourceId": "us-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 15,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 15,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidates-found",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-title-or-query-backed-mechanism": 1,
              "no-controlled-mechanism-in-source-text": 19
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 9,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 11
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 17,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 3
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "business",
    "jurisdiction": "US",
    "problem": "reduce customer churn",
    "grade": "BLOCKED",
    "candidateCount": 0,
    "actionableCount": 0,
    "relevantCount": 0,
    "expectedClassHits": 0,
    "missingFamilies": [
      "economic-support"
    ],
    "missingClasses": [
      "customer retention program",
      "loyalty program",
      "price stabilization support",
      "working capital support",
      "supplier diversification",
      "inventory buffer",
      "customer success management",
      "customer onboarding program"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 11,
    "sourceSearches": [
      {
        "sourceId": "us-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "business-implementation",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 19,
              "problem-relevance-gate": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 19,
              "problem-relevance-gate": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "business",
    "jurisdiction": "US",
    "problem": "reduce employee turnover",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 1,
    "actionableCount": 1,
    "relevantCount": 1,
    "expectedClassHits": 1,
    "missingFamilies": [],
    "missingClasses": [
      "manager training",
      "flexible scheduling",
      "employee assistance",
      "internal mobility"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 10,
    "sourceSearches": [
      {
        "sourceId": "us-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 15,
        "extractedCandidates": 1,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 15,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "insufficient-intervention-signal": 14
            },
            "rejectedCandidateSamples": [
              {
                "name": "Strategies for Retaining Offenders in Mandatory Drug Treatment Programs in Kings County, New York, 1994-1995",
                "interventionFamily": [
                  "public-safety",
                  "health-service",
                  "employment",
                  "infrastructure",
                  "regulatory"
                ],
                "problemTags": [
                  "reduce employee turnover",
                  "alternatives to institutionalization",
                  "criminal histories",
                  "drug treatment",
                  "offenders"
                ],
                "discoveryText": "Strategies for Retaining Offenders in Mandatory Drug Treatment Programs in Kings County, New York, 1994-1995 This study examined the relationship between legal pressure and drug treatment retention by assessing perceptions of legal pressure held by two groups of legally-mandated treatment clients: (1) participants of the Drug Treatment Alternative to Prison (DTAP) program operated by the Kings County (Brooklyn) District Attorney in New York City, and (2) a matched group of probationers, parolees"
              }
            ]
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "business-implementation",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidates-found",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "problem-relevance-gate": 14,
              "no-controlled-mechanism-in-source-text": 6
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 12,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 8
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "business",
    "jurisdiction": "CA",
    "problem": "reduce energy costs",
    "grade": "BLOCKED",
    "candidateCount": 0,
    "actionableCount": 0,
    "relevantCount": 0,
    "expectedClassHits": 0,
    "missingFamilies": [
      "economic-support",
      "energy"
    ],
    "missingClasses": [
      "energy efficiency retrofits",
      "building controls optimization",
      "equipment electrification",
      "energy procurement and contract optimization",
      "demand response and load shifting",
      "energy management systems",
      "onsite generation and storage",
      "energy audits and monitoring",
      "operational energy scheduling",
      "commercial energy rebate",
      "commercial energy rebates",
      "utility cost assistance",
      "energy cost assistance",
      "home energy assistance",
      "energy bill assistance",
      "utility bill assistance",
      "weatherization assistance",
      "energy efficiency financing",
      "energy efficiency retrofit"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 18,
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 27,
        "extractedCandidates": 8,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 4,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectionReasons": {
              "insufficient-intervention-signal": 3
            },
            "rejectedCandidateSamples": [
              {
                "name": "Reducing pest risk in birch wood products - The effective heat treatment for bronze birch borer Agrilus anxius (Coleoptera: Buprestidae) prepupae",
                "interventionFamily": [
                  "health-service",
                  "climate-resilience",
                  "regulatory"
                ],
                "problemTags": [
                  "reduce energy costs"
                ],
                "discoveryText": "Reducing pest risk in birch wood products - The effective heat treatment for bronze birch borer Agrilus anxius (Coleoptera: Buprestidae) prepupae PURPOSE: Determine the time and temperature combinations that result in partial and complete mortality of larvae of the Bronze birch borer DESCRIPTION: The protection of forest resources and the safe trade of forest products require phytosanitary measures which reduce the risk of pest movement to novel environments. Technically sound science to develop"
              },
              {
                "name": "Residential SolarHomes Program Installations in Nova Scotia",
                "interventionFamily": [
                  "infrastructure"
                ],
                "problemTags": [
                  "reduce energy costs"
                ],
                "discoveryText": "Residential SolarHomes Program Installations in Nova Scotia Nova Scotia is a national leader in reducing greenhouse gas emissions, and the province remains committed to fighting climate change. Solar electricity provides clean and affordable renewable electricity. The SolarHomes Program began in 2018 and provides a rebate to Nova Scotian homeowners who install eligible solar projects."
              }
            ]
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 4,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectionReasons": {
              "insufficient-intervention-signal": 3
            },
            "rejectedCandidateSamples": [
              {
                "name": "Reducing pest risk in birch wood products - The effective heat treatment for bronze birch borer Agrilus anxius (Coleoptera: Buprestidae) prepupae",
                "interventionFamily": [
                  "health-service",
                  "climate-resilience",
                  "regulatory"
                ],
                "problemTags": [
                  "reduce energy costs"
                ],
                "discoveryText": "Reducing pest risk in birch wood products - The effective heat treatment for bronze birch borer Agrilus anxius (Coleoptera: Buprestidae) prepupae PURPOSE: Determine the time and temperature combinations that result in partial and complete mortality of larvae of the Bronze birch borer DESCRIPTION: The protection of forest resources and the safe trade of forest products require phytosanitary measures which reduce the risk of pest movement to novel environments. Technically sound science to develop"
              },
              {
                "name": "Residential SolarHomes Program Installations in Nova Scotia",
                "interventionFamily": [
                  "infrastructure"
                ],
                "problemTags": [
                  "reduce energy costs"
                ],
                "discoveryText": "Residential SolarHomes Program Installations in Nova Scotia Nova Scotia is a national leader in reducing greenhouse gas emissions, and the province remains committed to fighting climate change. Solar electricity provides clean and affordable renewable electricity. The SolarHomes Program began in 2018 and provides a rebate to Nova Scotian homeowners who install eligible solar projects."
              }
            ]
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 1,
            "rejectionReasons": {},
            "rejectedCandidateSamples": [
              {
                "name": "Treatment of oil sands process-affected waters using a pilot-scale hybrid constructed wetland",
                "interventionFamily": [
                  "health-service",
                  "infrastructure"
                ],
                "problemTags": [
                  "reduce energy costs"
                ],
                "discoveryText": "Treatment of oil sands process-affected waters using a pilot-scale hybrid constructed wetland Constructed wetland treatment systems (CWTSs) could provide a passive, low-energy strategy for mitigating risks associated with oil sands process-affected waters (OSPWs). Due to the large volumes (over 975 million m3), heterogeneous composition, and acute and chronic toxicity of OSPW, passive and efficient treatment to decrease risks to biota will be necessary once operators obtain regulatory permission"
              }
            ]
          },
          {
            "queryLayer": "business-implementation",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 1,
            "rejectionReasons": {},
            "rejectedCandidateSamples": [
              {
                "name": "Reducing pest risk in birch wood products - The effective heat treatment for bronze birch borer Agrilus anxius (Coleoptera: Buprestidae) prepupae",
                "interventionFamily": [
                  "health-service",
                  "climate-resilience",
                  "regulatory"
                ],
                "problemTags": [
                  "reduce energy costs"
                ],
                "discoveryText": "Reducing pest risk in birch wood products - The effective heat treatment for bronze birch borer Agrilus anxius (Coleoptera: Buprestidae) prepupae PURPOSE: Determine the time and temperature combinations that result in partial and complete mortality of larvae of the Bronze birch borer DESCRIPTION: The protection of forest resources and the safe trade of forest products require phytosanitary measures which reduce the risk of pest movement to novel environments. Technically sound science to develop"
              }
            ]
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectionReasons": {
              "insufficient-intervention-signal": 3
            },
            "rejectedCandidateSamples": [
              {
                "name": "Reducing pest risk in birch wood products - The effective heat treatment for bronze birch borer Agrilus anxius (Coleoptera: Buprestidae) prepupae",
                "interventionFamily": [
                  "health-service",
                  "climate-resilience",
                  "regulatory"
                ],
                "problemTags": [
                  "reduce energy costs"
                ],
                "discoveryText": "Reducing pest risk in birch wood products - The effective heat treatment for bronze birch borer Agrilus anxius (Coleoptera: Buprestidae) prepupae PURPOSE: Determine the time and temperature combinations that result in partial and complete mortality of larvae of the Bronze birch borer DESCRIPTION: The protection of forest resources and the safe trade of forest products require phytosanitary measures which reduce the risk of pest movement to novel environments. Technically sound science to develop"
              },
              {
                "name": "Residential SolarHomes Program Installations in Nova Scotia",
                "interventionFamily": [
                  "infrastructure"
                ],
                "problemTags": [
                  "reduce energy costs"
                ],
                "discoveryText": "Residential SolarHomes Program Installations in Nova Scotia Nova Scotia is a national leader in reducing greenhouse gas emissions, and the province remains committed to fighting climate change. Solar electricity provides clean and affordable renewable electricity. The SolarHomes Program began in 2018 and provides a rebate to Nova Scotian homeowners who install eligible solar projects."
              }
            ]
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 13,
        "extractedCandidates": 1,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2,
              "non-intervention-resource": 1,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Reduce Impaired Driving Everywhere (R.I.D.E.) funding",
                "interventionFamily": [
                  "economic-support"
                ],
                "problemTags": [
                  "reduce energy costs",
                  "Gouvernement",
                  "Government",
                  "Justice and Public Safety",
                  "Justice et sécurité publique"
                ],
                "discoveryText": "Reduce Impaired Driving Everywhere (R.I.D.E.) funding This database contains the name of the grant recipient and funding paid since 2003/04. The R.I.D.E. grant provides funding to municipal and First Nations police services and Ontario Provincial Police contract locations to cover the cost of overtime or paid duty hours devoted to conducting R.I.D.E. spot checks beyond those carried out routinely by police services. *[R.I.D.E.]: Reduce Impaired Driving Everywhere Gouvernement Government Justice "
              }
            ]
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 3,
              "non-intervention-resource": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "business-implementation",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 19,
              "missing-title": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 17,
              "problem-relevance-gate": 2,
              "missing-title": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "business",
    "jurisdiction": "US",
    "problem": "increase employee training completion",
    "grade": "BLOCKED",
    "candidateCount": 0,
    "actionableCount": 0,
    "relevantCount": 0,
    "expectedClassHits": 0,
    "missingFamilies": [
      "employment"
    ],
    "missingClasses": [
      "retention program",
      "career pathway",
      "manager training",
      "flexible scheduling",
      "employee assistance",
      "skills training",
      "internal mobility"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 11,
    "sourceSearches": [
      {
        "sourceId": "us-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 15,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 15,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1,
              "insufficient-intervention-signal": 14
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "business-implementation",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "problem-relevance-gate": 14,
              "no-controlled-mechanism-in-source-text": 6
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "problem-relevance-gate": 12,
              "no-controlled-mechanism-in-source-text": 8
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "community",
    "jurisdiction": "US",
    "problem": "reduce youth violence",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 1,
    "actionableCount": 1,
    "relevantCount": 1,
    "expectedClassHits": 0,
    "missingFamilies": [
      "education"
    ],
    "missingClasses": [
      "credible messenger",
      "safe passage"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 10,
    "sourceSearches": [
      {
        "sourceId": "us-open-data-program-discovery",
        "status": "candidate-universe-expanded-incomplete",
        "recordsConsidered": 10,
        "extractedCandidates": 5,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "candidates-found",
            "recordsConsidered": 9,
            "extractedCandidates": 5,
            "rejectionReasons": {
              "insufficient-intervention-signal": 4
            },
            "rejectedCandidateSamples": [
              {
                "name": "Mentoring Youth for Leadership Initiative: Evaluating Impact, Program Practices, and Implementation on High-Risk Youth, United States, 2015-2018",
                "interventionFamily": [
                  "public-safety",
                  "infrastructure"
                ],
                "problemTags": [
                  "reduce youth violence",
                  "evaluation",
                  "families",
                  "mentorship",
                  "youths at risk"
                ],
                "discoveryText": "Mentoring Youth for Leadership Initiative: Evaluating Impact, Program Practices, and Implementation on High-Risk Youth, United States, 2015-2018 The aim of this study was to conduct an outcome and process evaluation of the Mentoring Youth for Leadership (MYL) project, which was spearheaded by Leadership Foundations (LF), and utilized an Elements of Effective Practice in Mentoring framework. LF's initiative was designed to reduce youth violence and delinquency, as they strengthen program practice"
              },
              {
                "name": "Chicago Public Schools \"Connect and Redirect to Respect\" (CRR) Program, Illinois, 2015-2018",
                "interventionFamily": [
                  "public-safety",
                  "economic-support"
                ],
                "problemTags": [
                  "reduce youth violence",
                  "intervention strategies",
                  "juvenile gangs",
                  "juvenile victims",
                  "school violence"
                ],
                "discoveryText": "Chicago Public Schools \"Connect and Redirect to Respect\" (CRR) Program, Illinois, 2015-2018 In 2014, Chicago Public Schools, looking to reduce the possibility of gun violence among school-aged youth, applied for a grant through the National Institute of Justice. CPS was awarded the Comprehensive School Safety Initiative grant and use said grant to establish the \"Connect and Redirect to Respect\" program. This program used student social media data to identify and intervene with students thought t"
              }
            ]
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 18,
              "no-title-or-query-backed-mechanism": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "problem-relevance-gate": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "problem-relevance-gate": 19,
              "no-controlled-mechanism-in-source-text": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "community",
    "jurisdiction": "AU",
    "problem": "reduce wildfire evacuation barriers",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 3,
    "actionableCount": 3,
    "relevantCount": 3,
    "expectedClassHits": 3,
    "missingFamilies": [],
    "missingClasses": [
      "cooling centre",
      "clean air shelter",
      "disaster preparedness training",
      "home weatherization",
      "tree canopy",
      "home cooling",
      "cool roof",
      "cool-roof",
      "heat-health outreach",
      "heat warning systems",
      "wildfire smoke mitigation",
      "smoke filtration",
      "air filtration retrofit"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 14,
    "sourceSearches": [
      {
        "sourceId": "sa-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "vic-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 3,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 3,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "pubmed-eutils",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "europe-pmc",
        "status": "candidates-found",
        "recordsConsidered": 100,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 18,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidates-found",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 19,
              "missing-title": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 8,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 15,
              "missing-title": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 5,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 15
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "research",
    "jurisdiction": "UK",
    "problem": "evaluate interventions to reduce homelessness",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 2,
    "actionableCount": 2,
    "relevantCount": 2,
    "expectedClassHits": 2,
    "missingFamilies": [],
    "missingClasses": [
      "rental assistance",
      "eviction prevention"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 16,
    "sourceSearches": [
      {
        "sourceId": "uk-gov-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 35,
        "extractedCandidates": 8,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 3
            },
            "rejectedCandidateSamples": [
              {
                "name": "Better Futures Fund",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "evaluate interventions to reduce homelessness"
                ],
                "discoveryText": "Better Futures Fund Information about the Better Futures Fund."
              },
              {
                "name": "Prison Leavers Project: innovating to tackle the complex causes of reoffending",
                "interventionFamily": [
                  "public-safety",
                  "infrastructure"
                ],
                "problemTags": [
                  "evaluate interventions to reduce homelessness"
                ],
                "discoveryText": "Prison Leavers Project: innovating to tackle the complex causes of reoffending A £20 million Shared Outcomes Fund initiative which works across sectors to test new ways to break the cycle of crime."
              }
            ]
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 3
            },
            "rejectedCandidateSamples": [
              {
                "name": "Prison Leavers Project: innovating to tackle the complex causes of reoffending",
                "interventionFamily": [
                  "public-safety",
                  "infrastructure"
                ],
                "problemTags": [
                  "evaluate interventions to reduce homelessness"
                ],
                "discoveryText": "Prison Leavers Project: innovating to tackle the complex causes of reoffending A £20 million Shared Outcomes Fund initiative which works across sectors to test new ways to break the cycle of crime."
              },
              {
                "name": "Crisis and Resilience Fund (1 April 2026 to 31 March 2029)",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "evaluate interventions to reduce homelessness"
                ],
                "discoveryText": "Crisis and Resilience Fund (1 April 2026 to 31 March 2029) Guidance for local authorities on delivering the Crisis and Resilience Fund in England."
              }
            ]
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 3,
              "record-like-title-without-executable-intervention": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 5
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 3
            },
            "rejectedCandidateSamples": [
              {
                "name": "Family Nurse Partnership programme",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "evaluate interventions to reduce homelessness"
                ],
                "discoveryText": "Family Nurse Partnership programme How the Family Nurse Partnership (FNP) supports first-time young parents, evidence for the programme, and where it is provided in England."
              },
              {
                "name": "Crisis and Resilience Fund (1 April 2026 to 31 March 2029)",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "evaluate interventions to reduce homelessness"
                ],
                "discoveryText": "Crisis and Resilience Fund (1 April 2026 to 31 March 2029) Guidance for local authorities on delivering the Crisis and Resilience Fund in England."
              }
            ]
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 4
            },
            "rejectedCandidateSamples": [
              {
                "name": "Prison Leavers Project: innovating to tackle the complex causes of reoffending",
                "interventionFamily": [
                  "public-safety",
                  "infrastructure"
                ],
                "problemTags": [
                  "evaluate interventions to reduce homelessness"
                ],
                "discoveryText": "Prison Leavers Project: innovating to tackle the complex causes of reoffending A £20 million Shared Outcomes Fund initiative which works across sectors to test new ways to break the cycle of crime."
              }
            ]
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 4
            },
            "rejectedCandidateSamples": [
              {
                "name": "Housing Benefit",
                "interventionFamily": [
                  "housing",
                  "economic-support"
                ],
                "problemTags": [
                  "evaluate interventions to reduce homelessness"
                ],
                "discoveryText": "Housing Benefit Housing Benefit or Local Housing Allowance (LHA) - rates, eligibility, claim form, calculator, appeals, 'Discretionary Housing Payment'."
              }
            ]
          }
        ]
      },
      {
        "sourceId": "uk-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 17,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2,
              "insufficient-intervention-signal": 3
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 3,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1,
              "insufficient-intervention-signal": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 2
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidates-found",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 9,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 11
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 17,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 3
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "research",
    "jurisdiction": "US",
    "problem": "study workforce displacement from automation",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 4,
    "actionableCount": 4,
    "relevantCount": 4,
    "expectedClassHits": 2,
    "missingFamilies": [],
    "missingClasses": [
      "redeployment",
      "wage subsidy"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 8,
    "sourceSearches": [
      {
        "sourceId": "us-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidates-found",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 19
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 15,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 6
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 12,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 8
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "research",
    "jurisdiction": "CA",
    "problem": "study energy poverty interventions",
    "grade": "BLOCKED",
    "candidateCount": 0,
    "actionableCount": 0,
    "relevantCount": 0,
    "expectedClassHits": 0,
    "missingFamilies": [
      "economic-support",
      "energy"
    ],
    "missingClasses": [
      "income support",
      "wage subsidy",
      "business support",
      "procurement intervention"
    ],
    "sourceFailureCount": 1,
    "sourceEmptyCount": 14,
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 14,
        "extractedCandidates": 1,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 4,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 3,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 2,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Charter Statement - Bill C-22: An Act to reduce poverty and to support the financial security of persons with disabilities by establishing the Canada disability benefit and making a consequential amendment to the Income Tax Act",
                "interventionFamily": [
                  "economic-support"
                ],
                "problemTags": [
                  "study energy poverty interventions"
                ],
                "discoveryText": "Charter Statement - Bill C-22: An Act to reduce poverty and to support the financial security of persons with disabilities by establishing the Canada disability benefit and making a consequential amendment to the Income Tax Act Section 4.2 of the Department of Justice Act requires the Minister of Justice to prepare a Charter Statement for every government bill to help inform public and Parliamentary debate on government bills. One of the Minister of Justice’s most important responsibilities is t"
              }
            ]
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 5,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 2,
              "non-intervention-artifact-pattern": 3
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": null,
            "status": "search-failed",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-actionable-controlled-mechanism": 16,
              "no-controlled-mechanism-in-source-text": 4
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 15,
              "problem-relevance-gate": 4,
              "missing-title": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "research",
    "jurisdiction": "AU",
    "problem": "study interventions to improve rural mobility",
    "grade": "BLOCKED",
    "candidateCount": 0,
    "actionableCount": 0,
    "relevantCount": 0,
    "expectedClassHits": 0,
    "missingFamilies": [
      "mobility-safety"
    ],
    "missingClasses": [
      "traffic calming",
      "bus priority",
      "protected bike lane",
      "pedestrian crossing",
      "demand responsive transit",
      "demand-responsive transit",
      "community transportation",
      "rural transit service",
      "transit subsidy",
      "community shuttle",
      "volunteer driver program"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 8,
    "sourceSearches": [
      {
        "sourceId": "sa-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "vic-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 60,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "problem-relevance-gate": 18,
              "no-controlled-mechanism-in-source-text": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "problem-relevance-gate": 16,
              "no-controlled-mechanism-in-source-text": 4
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "enterprise",
    "jurisdiction": "US",
    "problem": "reduce digital access gaps",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 1,
    "actionableCount": 1,
    "relevantCount": 1,
    "expectedClassHits": 0,
    "missingFamilies": [],
    "missingClasses": [
      "digital inclusion",
      "internet access support",
      "device lending",
      "digital literacy"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 9,
    "sourceSearches": [
      {
        "sourceId": "us-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidates-found",
        "recordsConsidered": 40,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 7,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 13
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "enterprise",
    "jurisdiction": "US",
    "problem": "reduce procurement cycle time",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 2,
    "actionableCount": 2,
    "relevantCount": 2,
    "expectedClassHits": 2,
    "missingFamilies": [
      "economic-support"
    ],
    "missingClasses": [
      "privacy impact assessment",
      "internal controls",
      "capacity planning",
      "supplier development program",
      "prompt payment program",
      "purchasing cooperative"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 8,
    "sourceSearches": [
      {
        "sourceId": "us-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "candidate-universe-expanded-incomplete",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 4,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-controlled-mechanism-in-source-text": 20
            },
            "rejectedCandidateSamples": []
          }
        ]
      }
    ]
  },
  {
    "workspace": "enterprise",
    "jurisdiction": "CA",
    "problem": "reduce employee burnout",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 2,
    "actionableCount": 2,
    "relevantCount": 2,
    "expectedClassHits": 2,
    "missingFamilies": [
      "employment"
    ],
    "missingClasses": [
      "workforce planning",
      "manager training",
      "skills training",
      "internal mobility",
      "frontline employee retention",
      "career pathways",
      "predictable scheduling",
      "supervisor coaching",
      "retention incentives",
      "workforce wellbeing",
      "adult skills completion",
      "adult skills programmes",
      "skills programmes",
      "skills programme completion",
      "training completion",
      "adult learner persistence",
      "rural workforce retention",
      "rural recruitment incentives",
      "relocation and housing support",
      "locum coverage",
      "team based rural practice",
      "telehealth enablement",
      "modular skills training",
      "learner coaching",
      "flexible learning delivery",
      "training completion incentives",
      "employer linked training",
      "recognition of prior learning"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 14,
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 23,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 3,
              "non-intervention-artifact-pattern": 1,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 2,
              "non-intervention-artifact-pattern": 2,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 2,
              "non-intervention-artifact-pattern": 3
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 4,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 2,
              "non-intervention-resource": 1,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 4,
        "extractedCandidates": 1,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 3,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": [
              {
                "name": "Family Responsibility Office (FRO) support filing packages service log",
                "interventionFamily": [
                  "housing"
                ],
                "problemTags": [
                  "reduce employee burnout",
                  "Gouvernement",
                  "Government",
                  "Housing Communities and Social Support",
                  "Logement collectivités et soutien social"
                ],
                "discoveryText": "Family Responsibility Office (FRO) support filing packages service log The Family Responsibility Office (FRO) uses this log of open service requests for support filing packages to manage its workload and to assign business services staff. Gouvernement Government Housing Communities and Social Support Logement collectivités et soutien social"
              }
            ]
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "candidate-universe-expanded-incomplete",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 2,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": []
      }
    ]
  },
  {
    "workspace": "enterprise",
    "jurisdiction": "CA",
    "problem": "improve remote service delivery",
    "grade": "BLOCKED",
    "candidateCount": 0,
    "actionableCount": 0,
    "relevantCount": 0,
    "expectedClassHits": 0,
    "missingFamilies": [],
    "missingClasses": [],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 15,
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 35,
        "extractedCandidates": 7,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 4,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2,
              "non-intervention-resource": 1,
              "insufficient-intervention-signal": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2,
              "insufficient-intervention-signal": 1,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Improving access to legal and psychosocial support services for women in refugee camps",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve remote service delivery"
                ],
                "discoveryText": "Improving access to legal and psychosocial support services for women in refugee camps A Canada-funded initiative provides support to women like Layla in Khanke Camp in Iraq."
              }
            ]
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 4
            },
            "rejectedCandidateSamples": [
              {
                "name": "Improving Service to our Customers — Delegation of Shared Services Canada Procurement Authorities",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve remote service delivery"
                ],
                "discoveryText": "Improving Service to our Customers — Delegation of Shared Services Canada Procurement Authorities This fact sheet provides an overview of changes made to the Shared Services Canada (SSC) Act concerning the delegation of SSC procurement authorities."
              }
            ]
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 4,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 4,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Innovation, selected service industries, number of new or significantly improved processes",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve remote service delivery"
                ],
                "discoveryText": "Innovation, selected service industries, number of new or significantly improved processes Innovation, selected service industries, number of new or significantly improved processes by range of number of processes, type of business unit and North American Industry Classification System (NAICS) for Canada, provinces and territories in 2003. (Terminated)"
              },
              {
                "name": "Innovation, selected service industries, novelty of new or significantly improved processes",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve remote service delivery"
                ],
                "discoveryText": "Innovation, selected service industries, novelty of new or significantly improved processes Innovation, selected service industries, novelty of new or significantly improved processes by novelty of processes, affirmation of novelty, type of business unit and North American Industry Classification System (NAICS) for Canada, provinces and territories in 2003. (Terminated)"
              }
            ]
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "insufficient-intervention-signal": 4
            },
            "rejectedCandidateSamples": [
              {
                "name": "Improving Service to our Customers — Delegation of Shared Services Canada Procurement Authorities",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve remote service delivery"
                ],
                "discoveryText": "Improving Service to our Customers — Delegation of Shared Services Canada Procurement Authorities This fact sheet provides an overview of changes made to the Shared Services Canada (SSC) Act concerning the delegation of SSC procurement authorities."
              }
            ]
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 27,
        "extractedCandidates": 9,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 3,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": [
              {
                "name": "Special needs service areas",
                "interventionFamily": [
                  "housing"
                ],
                "problemTags": [
                  "improve remote service delivery",
                  "Gouvernement",
                  "Government",
                  "Housing Communities and Social Support",
                  "Logement collectivités et soutien social"
                ],
                "discoveryText": "Special needs service areas The data is used to create reference and thematic maps The Special Needs Strategy was launched in February 2014 to improve services for children and youth with special needs and their families. Its three key areas include: * identifying kids' needs earlier and connecting them to the right help sooner * coordinating service planning * making the delivery of rehabilitation services seamless Gouvernement Government Housing Communities and Social Support Logement collecti"
              }
            ]
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1,
              "non-intervention-artifact-pattern": 2,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Tele-Mental Health service regions",
                "interventionFamily": [
                  "housing",
                  "health-service"
                ],
                "problemTags": [
                  "improve remote service delivery",
                  "Health",
                  "Health and wellness",
                  "Housing Communities and Social Support",
                  "Logement collectivités et soutien social"
                ],
                "discoveryText": "Tele-Mental Health service regions Ontario's Tele-Mental Health Service provides access to specialized mental health consultants to children and youth in rural, remote and underserved communities. This service uses videoconferencing. These shapefiles provide geospatial data used for mapping the 6 Tele-Mental Health service regions in Ontario. 3 serve the aboriginal population and 3 serve the general population. Health Health and wellness Housing Communities and Social Support Logement collectivi"
              }
            ]
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2,
              "insufficient-intervention-signal": 2
            },
            "rejectedCandidateSamples": [
              {
                "name": "Tele-Mental Health service regions",
                "interventionFamily": [
                  "housing",
                  "health-service"
                ],
                "problemTags": [
                  "improve remote service delivery",
                  "Health",
                  "Health and wellness",
                  "Housing Communities and Social Support",
                  "Logement collectivités et soutien social"
                ],
                "discoveryText": "Tele-Mental Health service regions Ontario's Tele-Mental Health Service provides access to specialized mental health consultants to children and youth in rural, remote and underserved communities. This service uses videoconferencing. These shapefiles provide geospatial data used for mapping the 6 Tele-Mental Health service regions in Ontario. 3 serve the aboriginal population and 3 serve the general population. Health Health and wellness Housing Communities and Social Support Logement collectivi"
              }
            ]
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Treasury Board Secretariat service delivery locations",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve remote service delivery",
                  "Gouvernement",
                  "Gouvernement et finances",
                  "Government",
                  "Government and Finance"
                ],
                "discoveryText": "Treasury Board Secretariat service delivery locations Dataset includes contact information for all Treasury Board Secretariat locations serving internal and external customers. Gouvernement Gouvernement et finances Government Government and Finance"
              },
              {
                "name": "Special needs service areas",
                "interventionFamily": [
                  "housing"
                ],
                "problemTags": [
                  "improve remote service delivery",
                  "Gouvernement",
                  "Government",
                  "Housing Communities and Social Support",
                  "Logement collectivités et soutien social"
                ],
                "discoveryText": "Special needs service areas The data is used to create reference and thematic maps The Special Needs Strategy was launched in February 2014 to improve services for children and youth with special needs and their families. Its three key areas include: * identifying kids' needs earlier and connecting them to the right help sooner * coordinating service planning * making the delivery of rehabilitation services seamless Gouvernement Government Housing Communities and Social Support Logement collecti"
              }
            ]
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 4,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Special needs service areas",
                "interventionFamily": [
                  "housing"
                ],
                "problemTags": [
                  "improve remote service delivery",
                  "Gouvernement",
                  "Government",
                  "Housing Communities and Social Support",
                  "Logement collectivités et soutien social"
                ],
                "discoveryText": "Special needs service areas The data is used to create reference and thematic maps The Special Needs Strategy was launched in February 2014 to improve services for children and youth with special needs and their families. Its three key areas include: * identifying kids' needs earlier and connecting them to the right help sooner * coordinating service planning * making the delivery of rehabilitation services seamless Gouvernement Government Housing Communities and Social Support Logement collecti"
              }
            ]
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 3,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Employment Service",
                "interventionFamily": [
                  "employment"
                ],
                "problemTags": [
                  "improve remote service delivery",
                  "Education and Training",
                  "Jobs and employment",
                  "Travail et emploi",
                  "Éducation et formation"
                ],
                "discoveryText": "Employment Service Demographic data about Employment Service clients that includes: * number of participants at workshops and information sessions * gender of assisted service clients * age cohort of assisted service clients at Employment Service registration * service outcomes for assisted clients at exit from the Employment Service * customer satisfaction levels of employers, unassisted service clients and assisted service clients at exit Please note that percentages may not add to 100% due to"
              },
              {
                "name": "Treasury Board Secretariat service delivery locations",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve remote service delivery",
                  "Gouvernement",
                  "Gouvernement et finances",
                  "Government",
                  "Government and Finance"
                ],
                "discoveryText": "Treasury Board Secretariat service delivery locations Dataset includes contact information for all Treasury Board Secretariat locations serving internal and external customers. Gouvernement Gouvernement et finances Government Government and Finance"
              }
            ]
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": []
      }
    ]
  },
  {
    "workspace": "enterprise",
    "jurisdiction": "UK",
    "problem": "reduce regulatory compliance delays",
    "grade": "BLOCKED",
    "candidateCount": 0,
    "actionableCount": 0,
    "relevantCount": 0,
    "expectedClassHits": 0,
    "missingFamilies": [
      "regulatory"
    ],
    "missingClasses": [
      "data governance program",
      "master data management",
      "privacy impact assessment",
      "compliance automation",
      "internal controls"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 15,
    "sourceSearches": [
      {
        "sourceId": "uk-gov-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 35,
        "extractedCandidates": 2,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 3,
              "record-like-title-without-executable-intervention": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Regulator of Social Housing and Housing Ombudsman Service: factsheet",
                "interventionFamily": [
                  "housing"
                ],
                "problemTags": [
                  "reduce regulatory compliance delays"
                ],
                "discoveryText": "Regulator of Social Housing and Housing Ombudsman Service: factsheet A factsheet to explain the role of the Regulator of Social Housing and Housing Ombudsman Service, and how residents can seek support."
              }
            ]
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 5
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 5
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 4,
              "record-like-title-without-executable-intervention": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 5
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 5
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 4
            },
            "rejectedCandidateSamples": [
              {
                "name": "Regulator of Social Housing and Housing Ombudsman Service: factsheet",
                "interventionFamily": [
                  "housing"
                ],
                "problemTags": [
                  "reduce regulatory compliance delays"
                ],
                "discoveryText": "Regulator of Social Housing and Housing Ombudsman Service: factsheet A factsheet to explain the role of the Regulator of Social Housing and Housing Ombudsman Service, and how residents can seek support."
              }
            ]
          }
        ]
      },
      {
        "sourceId": "uk-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 10,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 4,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 2,
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": []
      }
    ]
  },
  {
    "workspace": "enterprise",
    "jurisdiction": "UK",
    "problem": "improve data governance",
    "grade": "BLOCKED",
    "candidateCount": 0,
    "actionableCount": 0,
    "relevantCount": 0,
    "expectedClassHits": 0,
    "missingFamilies": [
      "regulatory"
    ],
    "missingClasses": [
      "data governance program",
      "master data management",
      "privacy impact assessment",
      "compliance automation",
      "internal controls"
    ],
    "sourceFailureCount": 0,
    "sourceEmptyCount": 15,
    "sourceSearches": [
      {
        "sourceId": "uk-gov-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 35,
        "extractedCandidates": 1,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "record-like-title-without-executable-intervention": 2,
              "no-actionable-title-or-description-signal": 3
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 4,
              "record-like-title-without-executable-intervention": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 3,
              "record-like-title-without-executable-intervention": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 4,
              "record-like-title-without-executable-intervention": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 4,
              "record-like-title-without-executable-intervention": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "no-actionable-title-or-description-signal": 4,
              "record-like-title-without-executable-intervention": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "record-like-title-without-executable-intervention": 2,
              "no-actionable-title-or-description-signal": 2
            },
            "rejectedCandidateSamples": [
              {
                "name": "External reviews of governance: guide for schools and academy trusts",
                "interventionFamily": [
                  "regulatory"
                ],
                "problemTags": [
                  "improve data governance"
                ],
                "discoveryText": "External reviews of governance: guide for schools and academy trusts How to arrange an effective external review of governance for your school or academy trust and improve the performance of your board."
              }
            ]
          }
        ]
      },
      {
        "sourceId": "uk-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 35,
        "extractedCandidates": 1,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 3,
              "insufficient-intervention-signal": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 4,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 4,
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 3,
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectionReasons": {
              "insufficient-intervention-signal": 3,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": [
              {
                "name": "Environmental Stewardship Scheme Agreements (England)",
                "interventionFamily": [
                  "regulatory"
                ],
                "problemTags": [
                  "improve data governance",
                  "Schemes",
                  "Agricultural Land",
                  "Area management/restriction/regulation zones and r",
                  "Environment"
                ],
                "discoveryText": "Environmental Stewardship Scheme Agreements (England) Environmental Stewardship Scheme holdings agreement polygons (includes farm business and payment info) Attribution statement: ©Rural Payments Agency. Contains Ordnance Survey data © Crown copyright and database right [year]. Schemes Agricultural Land Area management/restriction/regulation zones and r Environment Payment Rural environment"
              }
            ]
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 5
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 5
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": []
      }
    ]
  },
  {
    "workspace": "enterprise",
    "jurisdiction": "AU",
    "problem": "reduce infrastructure maintenance backlog",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 1,
    "actionableCount": 1,
    "relevantCount": 1,
    "expectedClassHits": 1,
    "missingFamilies": [],
    "missingClasses": [
      "capacity expansion",
      "redundancy",
      "incident response",
      "asset criticality ranking",
      "remote asset monitoring",
      "leak detection",
      "maintenance workforce scheduling",
      "spare parts optimization",
      "redundant communications networks",
      "interoperable radio systems",
      "satellite backup communications",
      "mobile emergency communications",
      "resilient power backup",
      "communications continuity exercises",
      "mutual aid communications protocols",
      "disaster communications",
      "emergency communications reliability"
    ],
    "sourceFailureCount": 1,
    "sourceEmptyCount": 3,
    "sourceSearches": [
      {
        "sourceId": "sa-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": null,
            "status": "search-failed",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "vic-open-data-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 2,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 1,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "candidates-found",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 1,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": []
      }
    ]
  },
  {
    "workspace": "enterprise",
    "jurisdiction": "CA",
    "problem": "reduce accessibility barriers in digital services",
    "grade": "USEFUL-INCOMPLETE",
    "candidateCount": 1,
    "actionableCount": 1,
    "relevantCount": 1,
    "expectedClassHits": 1,
    "missingFamilies": [],
    "missingClasses": [],
    "sourceFailureCount": 1,
    "sourceEmptyCount": 10,
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 35,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1,
              "insufficient-intervention-signal": 3,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 4,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 5
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1,
              "insufficient-intervention-signal": 2,
              "non-intervention-artifact-pattern": 2
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 1,
              "insufficient-intervention-signal": 4
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "workspace-taxonomy",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 4,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "mechanism/admin",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "insufficient-intervention-signal": 3,
              "non-intervention-artifact-pattern": 1,
              "non-intervention-resource": 1
            },
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "searched-empty",
        "recordsConsidered": 10,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-artifact-pattern": 2,
              "insufficient-intervention-signal": 3
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": "recall",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectionReasons": {
              "non-intervention-resource": 1,
              "insufficient-intervention-signal": 3,
              "non-intervention-artifact-pattern": 1
            },
            "rejectedCandidateSamples": []
          },
          {
            "queryLayer": null,
            "status": "search-failed",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "candidates-found",
        "recordsConsidered": 20,
        "extractedCandidates": 0,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 1,
            "rejectionReasons": {},
            "rejectedCandidateSamples": []
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "recordsConsidered": 0,
        "extractedCandidates": 0,
        "attempts": []
      }
    ]
  }
]
```

## Dedicated blocked-case diagnostics emitted by the workflow

```json
[
  {
    "workspace": "business",
    "jurisdiction": "US",
    "problem": "reduce customer churn",
    "candidateCount": 0,
    "observedFamilies": [],
    "missingExpectedFamilies": [
      "economic-support"
    ],
    "expectedClassHits": [],
    "missingExpectedClasses": [
      "customer retention program",
      "loyalty program",
      "price stabilization support",
      "working capital support",
      "supplier diversification",
      "inventory buffer",
      "customer success management",
      "customer onboarding program"
    ],
    "sourceSearches": [
      {
        "sourceId": "us-open-data-program-discovery",
        "status": "searched-empty",
        "queriesAttempted": 7,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "recall",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "workspace-taxonomy",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "business-implementation",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "queriesAttempted": 1,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": null,
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "queriesAttempted": 3,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 20
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 1,
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 19,
                "problem-relevance-gate": 1
              },
              "rejectedByRelevance": 1
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 1,
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 19,
                "problem-relevance-gate": 1
              },
              "rejectedByRelevance": 1
            },
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "openalex-works",
        "status": "search-failed",
        "queriesAttempted": 1,
        "failedQueryCount": 1,
        "failureClasses": {
          "provider-quota-exhausted": 1
        },
        "failureStages": {
          "provider-budget": 1
        },
        "terminalFailure": true,
        "failureReason": "upstream-http:429",
        "attempts": [
          {
            "queryLayer": "original",
            "status": "search-failed",
            "recordsConsidered": 0,
            "candidatesReturned": 0,
            "failureClass": "provider-quota-exhausted",
            "failureStage": "provider-budget",
            "terminal": true,
            "failureReason": "upstream-http:429",
            "failureStatus": 429,
            "providerReason": "Insufficient budget. This request costs $0.001 but you only have $0 remaining. Resets at 01:06 UTC. Need more? Add funds at https://openalex.org/pricing",
            "retryAfterMs": 21600000
          }
        ]
      }
    ]
  },
  {
    "workspace": "business",
    "jurisdiction": "UK",
    "problem": "improve hiring success",
    "candidateCount": 2,
    "observedFamilies": [
      "employment",
      "other"
    ],
    "missingExpectedFamilies": [],
    "expectedClassHits": [
      "structured interviews"
    ],
    "missingExpectedClasses": [
      "skills-based hiring",
      "work-sample assessments",
      "recruitment process redesign",
      "candidate sourcing strategy",
      "job description redesign",
      "recruitment automation",
      "candidate experience improvement",
      "onboarding redesign"
    ],
    "sourceSearches": [
      {
        "sourceId": "uk-gov-program-discovery",
        "status": "candidates-found",
        "queriesAttempted": 7,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectedByRelevance": 2,
            "rejectedCandidateSamples": [
              {
                "name": "First Homes scheme: first-time buyer's guide",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve hiring success"
                ],
                "discoveryText": "First Homes scheme: first-time buyer's guide How the First Homes scheme works, who is eligible, how to apply and the rules for managing a First Homes property after you buy one."
              },
              {
                "name": "Fisheries and Seafood Scheme",
                "interventionFamily": [
                  "food-access"
                ],
                "problemTags": [
                  "improve hiring success"
                ],
                "discoveryText": "Fisheries and Seafood Scheme Information about the Fisheries and Seafood Scheme"
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 2,
              "candidatesExtracted": 2,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 2,
                "record-like-title-without-executable-intervention": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 5
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Initial teacher training: opportunity to pilot innovative approaches in the provision of ITT",
                "interventionFamily": [
                  "employment"
                ],
                "problemTags": [
                  "improve hiring success"
                ],
                "discoveryText": "Initial teacher training: opportunity to pilot innovative approaches in the provision of ITT Existing accredited initial teacher training (ITT) providers have an opportunity to pilot innovative approaches in the provision of ITT."
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 4
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectedByRelevance": 2,
            "rejectedCandidateSamples": [
              {
                "name": "​​Planning Skills Delivery Fund (year 1): Guidance for applicants",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve hiring success"
                ],
                "discoveryText": "​​Planning Skills Delivery Fund (year 1): Guidance for applicants A fund for local authorities to help clear backlogs of planning applications and address skills gaps. Now closed for applications."
              },
              {
                "name": "Fisheries and Seafood Scheme",
                "interventionFamily": [
                  "food-access"
                ],
                "problemTags": [
                  "improve hiring success"
                ],
                "discoveryText": "Fisheries and Seafood Scheme Information about the Fisheries and Seafood Scheme"
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 2,
              "candidatesExtracted": 2,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 2,
                "record-like-title-without-executable-intervention": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "workspace-taxonomy",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 4,
                "record-like-title-without-executable-intervention": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "mechanism/admin",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Flat Rate Scheme for small businesses (VAT Notice 733)",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve hiring success"
                ],
                "discoveryText": "Flat Rate Scheme for small businesses (VAT Notice 733) Find out how to use the Flat Rate Scheme, who can use it and how to apply to join the scheme."
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 3,
                "record-like-title-without-executable-intervention": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "business-implementation",
            "queryPhase": "initial-plan",
            "status": "candidates-found",
            "recordsConsidered": 5,
            "extractedCandidates": 2,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Crisis and Resilience Fund (1 April 2026 to 31 March 2029)",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve hiring success"
                ],
                "discoveryText": "Crisis and Resilience Fund (1 April 2026 to 31 March 2029) Guidance for local authorities on delivering the Crisis and Resilience Fund in England."
              }
            ],
            "candidatesReturned": 1,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 2,
              "candidatesExtracted": 2,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 3
              }
            },
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "uk-open-data-program-discovery",
        "status": "searched-empty",
        "queriesAttempted": 7,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 4,
                "insufficient-intervention-signal": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Senior Civil Service Succession Management",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve hiring success"
                ],
                "discoveryText": "Senior Civil Service Succession Management Recruitment tool for matching candidates to upcoming Senior Civil Service (SCS) positions. Senior level data and salaries."
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 3,
                "insufficient-intervention-signal": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 3,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 3,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 1,
                "insufficient-intervention-signal": 2
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "workspace-taxonomy",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "mechanism/admin",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "business-implementation",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "queriesAttempted": 1,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": null,
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidate-universe-expanded-incomplete",
        "queriesAttempted": 3,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 20
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 3,
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "problem-relevance-gate": 3,
                "no-controlled-mechanism-in-source-text": 15,
                "no-executable-research-cue": 2
              },
              "rejectedByRelevance": 3
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "status": "candidates-found",
            "recordsConsidered": 19,
            "extractedCandidates": 15,
            "rejectedByRelevance": 0,
            "candidatesReturned": 15,
            "extractionDiagnostics": {
              "recordsSeen": 19,
              "recordsWithCandidates": 15,
              "candidatesExtracted": 15,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 4
              }
            },
            "failureReason": null
          }
        ]
      }
    ]
  },
  {
    "workspace": "business",
    "jurisdiction": "CA",
    "problem": "improve accessibility for customers with disabilities",
    "candidateCount": 4,
    "observedFamilies": [
      "accessibility",
      "other"
    ],
    "missingExpectedFamilies": [],
    "expectedClassHits": [
      "assistive technology",
      "accommodation program"
    ],
    "missingExpectedClasses": [
      "accessible design",
      "inclusive customer service"
    ],
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "searched-empty",
        "queriesAttempted": 7,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 3,
                "insufficient-intervention-signal": 1,
                "non-intervention-resource": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Veterans Affairs Canada’s Accessibility Action Plan 2022-2025",
                "interventionFamily": [
                  "employment",
                  "accessibility"
                ],
                "problemTags": [
                  "improve accessibility for customers with disabilities"
                ],
                "discoveryText": "Veterans Affairs Canada’s Accessibility Action Plan 2022-2025 Veterans Affairs Canada’s Accessibility Action Plan 2022-2025: Table of contents 1.0 General 1.1 Introduction message 1.2 Process for receiving and dealing with accessibility-related feedback 1.3 Message from the Deputy Minister 1.4 Message from the Accessibility Network 1.5 Accessibility statement 2.0 Areas described under section 5 of the Act 2.1 Employment 2.2 The built environment 2.3 Information and Communication Technologies (IC"
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "insufficient-intervention-signal": 3,
                "non-intervention-artifact-pattern": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "recall",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Improving Service to our Customers — Delegation of Shared Services Canada Procurement Authorities",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve accessibility for customers with disabilities"
                ],
                "discoveryText": "Improving Service to our Customers — Delegation of Shared Services Canada Procurement Authorities This fact sheet provides an overview of changes made to the Shared Services Canada (SSC) Act concerning the delegation of SSC procurement authorities."
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "insufficient-intervention-signal": 4
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 4,
                "non-intervention-resource": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Veterans Affairs Canada Audit of Program of Choice 12 - Related Health Services - September 2014",
                "interventionFamily": [
                  "health-service",
                  "economic-support",
                  "digital-access",
                  "regulatory"
                ],
                "problemTags": [
                  "improve accessibility for customers with disabilities"
                ],
                "discoveryText": "Veterans Affairs Canada Audit of Program of Choice 12 - Related Health Services - September 2014 The Veterans Affairs Canada Health Care Benefits Program provides eligible Veterans and other qualified individuals with benefits and services, such as medical, surgical and dental care, prosthetic devices and home adaptations, through 14 Programs of Choice. Under the Veterans Health Care Regulations and Canadian Forces Members and Veterans Re-establishment and Compensation Act, eligible Veterans and"
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "insufficient-intervention-signal": 1,
                "non-intervention-artifact-pattern": 2,
                "non-intervention-resource": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "workspace-taxonomy",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 2,
                "insufficient-intervention-signal": 3
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "business-implementation",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 4,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Veterans Affairs Canada’s Accessibility Action Plan 2022-2025",
                "interventionFamily": [
                  "employment",
                  "accessibility"
                ],
                "problemTags": [
                  "improve accessibility for customers with disabilities"
                ],
                "discoveryText": "Veterans Affairs Canada’s Accessibility Action Plan 2022-2025 Veterans Affairs Canada’s Accessibility Action Plan 2022-2025: Table of contents 1.0 General 1.1 Introduction message 1.2 Process for receiving and dealing with accessibility-related feedback 1.3 Message from the Deputy Minister 1.4 Message from the Accessibility Network 1.5 Accessibility statement 2.0 Areas described under section 5 of the Act 2.1 Employment 2.2 The built environment 2.3 Information and Communication Technologies (IC"
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 4,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "non-intervention-resource": 2,
                "insufficient-intervention-signal": 1
              }
            },
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "candidates-found",
        "queriesAttempted": 7,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "insufficient-intervention-signal": 2,
                "non-intervention-artifact-pattern": 2,
                "non-intervention-resource": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "recall",
            "queryPhase": "initial-plan",
            "status": "candidates-found",
            "recordsConsidered": 5,
            "extractedCandidates": 3,
            "rejectedByRelevance": 2,
            "rejectedCandidateSamples": [
              {
                "name": "Supervised Access Program: French language services complaints",
                "interventionFamily": [
                  "other"
                ],
                "problemTags": [
                  "improve accessibility for customers with disabilities",
                  "Justice and Public Safety",
                  "Justice et sécurité publique",
                  "Law and safety",
                  "Lois et sécurité"
                ],
                "discoveryText": "Supervised Access Program: French language services complaints Includes documentation of complaints received from the public about the provision of French Language Services by Supervised Access Program Centres. Justice and Public Safety Justice et sécurité publique Law and safety Lois et sécurité"
              },
              {
                "name": "Community Care Access Centre (CCAC) service volumes",
                "interventionFamily": [
                  "housing",
                  "health-service",
                  "economic-support",
                  "infrastructure"
                ],
                "problemTags": [
                  "improve accessibility for customers with disabilities",
                  "Health",
                  "Health and wellness",
                  "Housing Communities and Social Support",
                  "Logement collectivités et soutien social"
                ],
                "discoveryText": "Community Care Access Centre (CCAC) service volumes This dataset contains facility level summations of relative resource weights that are used as a measure of service provided. This relative resource weights are used as a significant factor in the funding of Community Care Access Centres. Health Health and wellness Housing Communities and Social Support Logement collectivités et soutien social Santé Santé et bien-être"
              }
            ],
            "candidatesReturned": 1,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 3,
              "candidatesExtracted": 3,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 1,
                "non-intervention-resource": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "insufficient-intervention-signal": 3,
                "non-intervention-resource": 1,
                "non-intervention-artifact-pattern": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "workspace-taxonomy",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 3,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 3,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-intervention-resource": 1,
                "insufficient-intervention-signal": 2
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "business-implementation",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "queriesAttempted": 1,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": null,
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidates-found",
        "queriesAttempted": 3,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 20
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 13,
            "rejectedByRelevance": 0,
            "candidatesReturned": 13,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 12,
              "candidatesExtracted": 13,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 8
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 6,
            "rejectedByRelevance": 6,
            "candidatesReturned": 6,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 6,
              "candidatesExtracted": 6,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 13,
                "no-executable-research-cue": 1
              },
              "rejectedByRelevance": 6
            },
            "failureReason": null
          }
        ]
      }
    ]
  },
  {
    "workspace": "research",
    "jurisdiction": "UK",
    "problem": "evaluate ways to reduce hospital waiting times",
    "candidateCount": 4,
    "observedFamilies": [
      "health-service",
      "public-service"
    ],
    "missingExpectedFamilies": [],
    "expectedClassHits": [
      "community paramedicine",
      "mobile crisis response",
      "patient flow management",
      "triage redesign"
    ],
    "missingExpectedClasses": [
      "care navigation",
      "overdose prevention",
      "clean air intervention",
      "respiratory health outreach",
      "heat-health outreach",
      "hospital waiting times",
      "hospital wait times",
      "appointment scheduling",
      "discharge coordination",
      "care delays",
      "queue management",
      "waiting list management",
      "centralized referral management",
      "hospital bed management",
      "elective care capacity expansion"
    ],
    "sourceSearches": [
      {
        "sourceId": "uk-gov-program-discovery",
        "status": "searched-empty",
        "queriesAttempted": 7,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 4,
                "record-like-title-without-executable-intervention": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 5
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "recall",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "New Style Employment and Support Allowance",
                "interventionFamily": [
                  "employment"
                ],
                "problemTags": [
                  "evaluate ways to reduce hospital waiting times"
                ],
                "discoveryText": "New Style Employment and Support Allowance You may be able to claim New Style Employment and Support Allowance with, or instead of Universal Credit, depending on your National Insurance record."
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 4
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Child Benefit",
                "interventionFamily": [
                  "economic-support"
                ],
                "problemTags": [
                  "evaluate ways to reduce hospital waiting times"
                ],
                "discoveryText": "Child Benefit Child Benefit - child benefit rates, eligibility, how to claim, child benefit claim form CH2."
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 4
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 5
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 5
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "recall",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-actionable-title-or-description-signal": 5
              }
            },
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "uk-open-data-program-discovery",
        "status": "searched-empty",
        "queriesAttempted": 7,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 2,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 2
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "recall",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 2,
                "insufficient-intervention-signal": 3
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Trace elements in residential indoor vacuum dust, collected via a citizen-led sampling approach and analysed by XRF (NERC Grant NE/T004401/1)",
                "interventionFamily": [
                  "health-service",
                  "economic-support",
                  "infrastructure"
                ],
                "problemTags": [
                  "evaluate ways to reduce hospital waiting times",
                  "NERC_DDC",
                  "Trace elements"
                ],
                "discoveryText": "Trace elements in residential indoor vacuum dust, collected via a citizen-led sampling approach and analysed by XRF (NERC Grant NE/T004401/1) A dataset of trace metal concentrations (As, Cu, Cr, Mn, Ni, Pb and Zn) in indoor dust from homes from 11 countries, along with a suite of potentially contributory residential characteristics. A household vacuum dust sample, collected by the study participant using their regular vacuum cleaner, was submitted to the laboratory for analysis by X-Ray fluoresc"
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 4
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "recall",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "insufficient-intervention-signal": 2,
                "non-intervention-artifact-pattern": 2,
                "non-intervention-resource": 1
              }
            },
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "queriesAttempted": 1,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 6,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": null,
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "pubmed-eutils",
        "status": "candidates-found",
        "queriesAttempted": 4,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 0,
            "extractedCandidates": 3,
            "rejectedByRelevance": 0,
            "candidatesReturned": 3,
            "extractionDiagnostics": null,
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 0,
            "extractedCandidates": 1,
            "rejectedByRelevance": 0,
            "candidatesReturned": 1,
            "extractionDiagnostics": null,
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": null,
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 0,
            "extractedCandidates": 1,
            "rejectedByRelevance": 0,
            "candidatesReturned": 1,
            "extractionDiagnostics": null,
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "europe-pmc",
        "status": "candidates-found",
        "queriesAttempted": 6,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 8,
            "rejectedByRelevance": 0,
            "candidatesReturned": 8,
            "extractionDiagnostics": null,
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 3,
            "rejectedByRelevance": 0,
            "candidatesReturned": 3,
            "extractionDiagnostics": null,
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 20,
            "rejectedByRelevance": 0,
            "candidatesReturned": 20,
            "extractionDiagnostics": null,
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": null,
            "failureReason": null
          },
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": null,
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": null,
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "candidate-universe-expanded-incomplete",
        "queriesAttempted": 3,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 20
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 1,
            "rejectedByRelevance": 0,
            "candidatesReturned": 1,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 18,
                "missing-title": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "candidates-found",
            "recordsConsidered": 20,
            "extractedCandidates": 8,
            "rejectedByRelevance": 0,
            "candidatesReturned": 8,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 8,
              "candidatesExtracted": 8,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 12
              }
            },
            "failureReason": null
          }
        ]
      }
    ]
  },
  {
    "workspace": "research",
    "jurisdiction": "CA",
    "problem": "study energy poverty interventions",
    "candidateCount": 0,
    "observedFamilies": [],
    "missingExpectedFamilies": [
      "economic-support",
      "energy"
    ],
    "expectedClassHits": [],
    "missingExpectedClasses": [
      "energy poverty",
      "energy insecurity",
      "fuel poverty",
      "utility assistance",
      "energy bill assistance",
      "home energy assistance",
      "income support",
      "affordability assistance",
      "utility bill assistance",
      "weatherization assistance",
      "energy efficiency retrofit",
      "home weatherization"
    ],
    "sourceSearches": [
      {
        "sourceId": "ca-program-discovery",
        "status": "searched-empty",
        "queriesAttempted": 7,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 2,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 2
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "recall",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "insufficient-intervention-signal": 4,
                "non-intervention-artifact-pattern": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 3,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 3,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "insufficient-intervention-signal": 2,
                "non-intervention-artifact-pattern": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 1,
            "rejectedByRelevance": 1,
            "rejectedCandidateSamples": [
              {
                "name": "Charter Statement - Bill C-22: An Act to reduce poverty and to support the financial security of persons with disabilities by establishing the Canada disability benefit and making a consequential amendment to the Income Tax Act",
                "interventionFamily": [
                  "economic-support"
                ],
                "problemTags": [
                  "study energy poverty interventions"
                ],
                "discoveryText": "Charter Statement - Bill C-22: An Act to reduce poverty and to support the financial security of persons with disabilities by establishing the Canada disability benefit and making a consequential amendment to the Income Tax Act Section 4.2 of the Department of Justice Act requires the Minister of Justice to prepare a Charter Statement for every government bill to help inform public and Parliamentary debate on government bills. One of the Minister of Justice’s most important responsibilities is t"
              }
            ],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 2,
              "recordsWithCandidates": 1,
              "candidatesExtracted": 1,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 1
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "workspace-taxonomy",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 2,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 2,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-intervention-artifact-pattern": 2
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "ca-ontario-program-discovery",
        "status": "searched-empty",
        "queriesAttempted": 7,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "recall",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 5,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 5,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "insufficient-intervention-signal": 2,
                "non-intervention-artifact-pattern": 3
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "vocabulary-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "legacy-class-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "workspace-taxonomy",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "queryPhase": "initial-plan",
            "status": "searched-empty",
            "recordsConsidered": 0,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "rejectedCandidateSamples": [],
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 0,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {}
            },
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "openaire-graph",
        "status": "searched-empty",
        "queriesAttempted": 1,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": null,
            "failureReason": null
          }
        ]
      },
      {
        "sourceId": "crossref-works",
        "status": "searched-empty",
        "queriesAttempted": 3,
        "failedQueryCount": 0,
        "failureClasses": {},
        "failureStages": {},
        "terminalFailure": false,
        "failureReason": null,
        "attempts": [
          {
            "queryLayer": "original",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "non-actionable-controlled-mechanism": 16,
                "no-controlled-mechanism-in-source-text": 4
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 0,
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 20
              }
            },
            "failureReason": null
          },
          {
            "queryLayer": "family-expansion",
            "status": "searched-empty",
            "recordsConsidered": 20,
            "extractedCandidates": 0,
            "rejectedByRelevance": 4,
            "candidatesReturned": 0,
            "extractionDiagnostics": {
              "recordsSeen": 20,
              "recordsWithCandidates": 0,
              "candidatesExtracted": 0,
              "rejectionReasons": {
                "no-controlled-mechanism-in-source-text": 15,
                "problem-relevance-gate": 4,
                "missing-title": 1
              },
              "rejectedByRelevance": 4
            },
            "failureReason": null
          }
        ]
      }
    ]
  }
]
```

## Required next actions derived from the evidence

1. Run the new rejected-record sample capture against the same case set. Historical logs contain aggregate rejection reasons and a small number of already-extracted-but-irrelevant samples; they do not preserve the raw rejected catalogue records.
2. Add programme registries for justice, education, workforce, economic support and service delivery. Prioritize source-specific APIs rather than widening generic CKAN title matching.
3. Split intervention lead discovery from effectiveness literature retrieval. Keep Crossref as metadata fallback only.
4. For each source, measure raw records -> extracted leads -> relevance-qualified leads -> unique candidate families. Preserve samples at each rejection stage.
5. Run live 12, canonical 60 and independent random 60 after focused tests pass; do not reduce thresholds.
