agent-browser eval '(() => {
 const read = selector => {
   const button = document.querySelector(selector);
   const style = getComputedStyle(button);
   return {
     color: style.backgroundColor,
     radius: style.borderRadius,
     height: style.minHeight,
     full: Math.abs(button.getBoundingClientRect().width - button.closest("form").getBoundingClientRect().width) < 1
   };
 };
 return { buyer: read("[data-tk=intake] [type=submit]"), reviewer: read("[data-tk=row] [type=submit]") };
})()' > "$TRIAL/$MODE.json"
shot "$MODE"
