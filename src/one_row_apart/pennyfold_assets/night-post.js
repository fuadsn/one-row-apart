"use strict";
// The story and all of its printed choices travel together in a saved draft.
function nightPost() {
    const route = (label, to, when = "either", turn = false) => ({label, to, when, turn});
    return {
        format: "pennyfold/1",
        title: "The Night Post",
        byline: "Night Window Editions",
        startSide: "heads",
        pages: [
            {
                title: "The sorting room",
                body: "One blue envelope shivers in the pigeonholes. Its address reads “Whoever is still awake.” Outside, the last tram rings its bell.",
                choices: [route("Take the lamp stairs", 3), route("Ride the last tram", 4)],
            },
            {
                title: "The lamp stairs",
                body: "A keeper weighs the letter in her palm. “One side asks, one side answers,” she says. Look at the coin you brought up the stairs.",
                choices: [route("Ask the keeper", 5, "heads"), route("Open the roof hatch", 7, "tails")],
            },
            {
                title: "The last tram",
                body: "“My fare is a little moon,” says the driver. He holds out a ticket to the lamp stairs. Behind him a boardwalk leads down to the quay.",
                choices: [route("Pay the fare", 3, "either", true), route("Walk to the quay", 6)],
            },
            {
                title: "The pigeon loft",
                body: "A sleepy bird pecks the blue seal. You could leave the letter here, or turn your coin and take the keeper at her word.",
                choices: [route("Send it by pigeon", 8), route("Try the stairs again", 3, "either", true)],
            },
            {
                title: "The tide drawer",
                body: "A cabinet floats at the edge of the quay. You tuck the envelope in its dry top drawer. Downriver, a window lights up before the cabinet rounds the bend.",
                choices: [],
            },
            {
                title: "The roof garden",
                body: "The stars are holes punched in an immense tin roof. Someone in slippers is waiting beside a tiny letterbox. “I thought you might still be up,” you say.",
                choices: [],
            },
            {
                title: "First delivery",
                body: "At dawn the pigeon returns with a smaller envelope tied to one foot. Inside, on paper thin as a wing, a single line reads “I read it twice.”",
                choices: [],
            },
        ],
    };
}
if (typeof module !== "undefined") module.exports = nightPost;
