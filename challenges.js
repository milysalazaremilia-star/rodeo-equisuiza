/**
 * Banco oficial de 22 retos fotográficos para la Fiesta de Navidad de Seguros Equisuiza.
 * A cada participante se le asignan 3 retos al azar (persistidos en su dispositivo).
 */
(function (global) {
  const CATEGORIES = {
    innovacion: {
      id: "innovacion",
      label: "Innovación",
      badgeBg: "#C4F99B",
      badgeText: "#001814",
      accent: "#087860"
    },
    dinamismo: {
      id: "dinamismo",
      label: "Dinamismo",
      badgeBg: "#F5D027",
      badgeText: "#001814",
      accent: "#F0AC3C"
    },
    cercania: {
      id: "cercania",
      label: "Cercanía",
      badgeBg: "#E1FFCB",
      badgeText: "#003F36",
      accent: "#003F36"
    },
    navidad: {
      id: "navidad",
      label: "Especial Navidad",
      badgeBg: "#D4C8FC",
      badgeText: "#001814",
      accent: "#A68AFB"
    }
  };

  const CHALLENGES = [
    // Desafíos de Innovación
    {
      id: "inn-1",
      category: "innovacion",
      text: "Tómate una foto con alguien que siempre tenga una idea nueva."
    },
    {
      id: "inn-2",
      category: "innovacion",
      text: "Tómate una foto con la persona que encuentra soluciones donde otros ven problemas."
    },
    {
      id: "inn-3",
      category: "innovacion",
      text: "Tómate una foto con alguien que se atreva a hacer las cosas diferente."
    },
    {
      id: "inn-4",
      category: "innovacion",
      text: "Tómate una foto con la persona más creativa del equipo."
    },
    {
      id: "inn-5",
      category: "innovacion",
      text: "Tómate una foto con alguien que siempre tenga una propuesta innovadora."
    },

    // Desafíos de Dinamismo
    {
      id: "din-1",
      category: "dinamismo",
      text: "Tómate una foto con la persona más energética de la oficina."
    },
    {
      id: "din-2",
      category: "dinamismo",
      text: "Tómate una foto con alguien que siempre esté dispuesto a ayudar."
    },
    {
      id: "din-3",
      category: "dinamismo",
      text: "Tómate una foto con la persona que nunca se queda de brazos cruzados."
    },
    {
      id: "din-4",
      category: "dinamismo",
      text: "Tómate una foto con alguien que siempre contagie entusiasmo."
    },
    {
      id: "din-5",
      category: "dinamismo",
      text: "Tómate una foto con la persona que hace que las cosas sucedan."
    },

    // Desafíos de Cercanía
    {
      id: "cer-1",
      category: "cercania",
      text: "Tómate una foto con tu líder de equipo."
    },
    {
      id: "cer-2",
      category: "cercania",
      text: "Tómate una foto con alguien de un departamento diferente al tuyo."
    },
    {
      id: "cer-3",
      category: "cercania",
      text: "Tómate una foto con una persona que te haya ayudado este año."
    },
    {
      id: "cer-4",
      category: "cercania",
      text: "Tómate una foto con alguien con quien hayas trabajado por primera vez este año."
    },
    {
      id: "cer-5",
      category: "cercania",
      text: "Tómate una foto con alguien que siempre tenga una sonrisa para compartir."
    },
    {
      id: "cer-6",
      category: "cercania",
      text: "Tómate una foto con una persona que te inspire confianza."
    },
    {
      id: "cer-7",
      category: "cercania",
      text: "Tómate una foto con alguien que hayas conocido gracias a esta empresa."
    },

    // Desafíos Especiales de Navidad
    {
      id: "nav-1",
      category: "navidad",
      text: "Tómate una foto con tres personas de diferentes departamentos."
    },
    {
      id: "nav-2",
      category: "navidad",
      text: "Tómate una foto con alguien con quien nunca te habías tomado una foto."
    },
    {
      id: "nav-3",
      category: "navidad",
      text: "Tómate una foto con la persona que más te hizo reír este año."
    },
    {
      id: "nav-4",
      category: "navidad",
      text: "Tómate una foto con alguien que te haya enseñado algo nuevo."
    },
    {
      id: "nav-5",
      category: "navidad",
      text: "Tómate una foto con un compañero con quien hayas compartido un gran logro."
    }
  ];

  function secureRandomInt(maxExclusive) {
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      const arr = new Uint32Array(1);
      global.crypto.getRandomValues(arr);
      return arr[0] % maxExclusive;
    }
    return Math.floor(Math.random() * maxExclusive);
  }

  function shuffle(array) {
    const copy = array.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = secureRandomInt(i + 1);
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  /**
   * Elige 3 retos al azar asegurando variedad entre categorías:
   * selecciona 3 categorías distintas al azar y toma 1 reto aleatorio de cada una.
   */
  function pickRandomChallenges(count) {
    const target = count || 3;
    const categoryKeys = shuffle(Object.keys(CATEGORIES));
    const chosen = [];

    for (let i = 0; i < Math.min(target, categoryKeys.length); i++) {
      const catId = categoryKeys[i];
      const pool = CHALLENGES.filter((c) => c.category === catId);
      if (pool.length > 0) {
        chosen.push(pool[secureRandomInt(pool.length)]);
      }
    }

    // Si por alguna razón hicieran falta más, completa sin repetir
    if (chosen.length < target) {
      const remaining = shuffle(
        CHALLENGES.filter((c) => !chosen.some((x) => x.id === c.id))
      );
      while (chosen.length < target && remaining.length > 0) {
        chosen.push(remaining.shift());
      }
    }

    return shuffle(chosen);
  }

  function getChallengeById(id) {
    return CHALLENGES.find((c) => c.id === id) || null;
  }

  function getCategory(catId) {
    return CATEGORIES[catId] || CATEGORIES.innovacion;
  }

  global.EQUISUIZA_CHALLENGES = {
    CATEGORIES,
    CHALLENGES,
    pickRandomChallenges,
    getChallengeById,
    getCategory
  };
})(window);
