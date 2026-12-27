import { useState } from "react";
import { Editor } from "@workspace/ui/components/editor/Editor";
import { Header } from "@/components/Header";
import { Settings } from "@/components/Settings";

function App() {
  const [showSettings, setShowSettings] = useState(false);

  if (showSettings) return <Settings onBack={() => setShowSettings(false)} />;

  return (
    <>
      <Header onOpenSettings={() => setShowSettings(true)} />
      <main className="p-3 grow">
        <Editor
          className="w-full h-full"
          textAreaProps={{
            className: "h-[calc(100vh-10rem)] resize-none",
            autoFocus: true,
          }}
          defaultFontSize={18}
          toolbarOffset={12}
        />
      </main>
    </>
  );
}

export default App;
